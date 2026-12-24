#!/usr/bin/env python3
"""Lets the Spilled app learn an infrared remote on this computer.

The app asks for one button after another. This passes on the raw code of whatever is pressed,
of any make of remote, and then loads what was learned into the kernel. From then on the remote
is a keyboard: nothing here runs between a press and the app.

    GET    /       {"receiver": true, "learned": 11}
    GET    /learn  a stream of {"code": "0xff53ac", "protocol": "nec"}, for as long as it is open
    POST   /keys   {"up": {"code": "0xff53ac", "protocol": "nec"}, ...}
    DELETE /keys   back to the remote it was set up with
"""

from __future__ import annotations

import fcntl
import json
import os
import select
import struct
import subprocess
import sys
import threading
import time
import tomllib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(os.environ.get("PORT", "8766"))
ORIGINS = set(os.environ.get("SPILLED_ORIGINS", "").split())
BASE = Path(os.environ.get("SPILLED_IR_BASE", "/etc/rc_keymaps/argon-spilled.toml"))
LEARNED = Path(os.environ.get("STATE_DIRECTORY", "/var/lib/spilled-ir")) / "learned.json"

KEYS = {
    "up": "KEY_UP",
    "down": "KEY_DOWN",
    "left": "KEY_LEFT",
    "right": "KEY_RIGHT",
    "ok": "KEY_ENTER",
    "back": "KEY_ESC",
    "home": "KEY_HOME",
    "menu": "KEY_C",
    "play": "KEY_PLAYPAUSE",
    "volumeUp": "KEY_VOLUMEUP",
    "volumeDown": "KEY_VOLUMEDOWN",
}

# `enum rc_proto` of linux/lirc.h, by the name its decoder has in sysfs.
DECODERS = {
    2: "rc-5", 3: "rc-5", 4: "rc-5-sz", 5: "jvc", 6: "sony", 7: "sony", 8: "sony",
    9: "nec", 10: "nec", 11: "nec", 12: "sanyo", 15: "rc-6", 16: "rc-6", 17: "rc-6",
    18: "rc-6", 19: "rc-6", 20: "sharp", 24: "rc-mm", 25: "rc-mm", 26: "rc-mm",
}  # fmt: skip

LIRC_SET_REC_MODE = 0x40046912
LIRC_MODE_SCANCODE = 8
LIRC_REPEAT = 2
SCANCODE = struct.Struct("=QHHIQ")
EVIOCGRAB = 0x40044590

# A held button keeps sending. Shorter gaps than this are still the same press.
HELD = 0.25
LONGEST = 300


class Presses:
    """Turns what the receiver reports into single presses."""

    def __init__(self) -> None:
        self.last: tuple[int, str] | None = None
        self.at = -1.0

    def take(self, record: bytes, now: float) -> dict | None:
        _, flags, proto, _, code = SCANCODE.unpack(record)
        decoder = DECODERS.get(proto)
        if not decoder:
            return None
        # Two decoders can make something of one signal: the first one counts.
        same = self.last == (code, decoder)
        held = flags & LIRC_REPEAT or now - self.at < (HELD if same else HELD / 2)
        if held:
            if same or flags & LIRC_REPEAT:
                self.at = now
            return None
        self.last, self.at = (code, decoder), now
        return {"code": f"{code:#x}", "protocol": decoder}


class Receiver:
    """The infrared receiver, wherever the kernel put it."""

    def __init__(self, path: Path) -> None:
        self.path = path

    @classmethod
    def find(cls) -> Receiver | None:
        for path in sorted(Path("/sys/class/rc").glob("rc*")):
            # The others are HDMI-CEC.
            if "nec" in (path / "protocols").read_text().replace("[", " ").replace("]", " ").split():
                return cls(path)
        return None

    def _device(self, pattern: str, folder: str) -> str:
        return folder + next(self.path.glob(pattern)).name

    def listen_to(self, decoders: set[str]) -> None:
        known = (self.path / "protocols").read_text().replace("[", "").replace("]", "").split()
        # A name without a plus would switch off the ones before it.
        (self.path / "protocols").write_text(" ".join(["none", *(f"+{d}" for d in known if d in decoders)]))

    def load(self, codes: dict[int, tuple[str, str]]) -> None:
        """`codes` has a key and a decoder for every code."""
        self.listen_to({decoder for _, decoder in codes.values()})
        lines = ['[[protocols]]', 'name = "spilled"', 'protocol = "nec"', "[protocols.scancodes]"]
        lines += [f'{code:#x} = "{key}"' for code, (key, _) in codes.items()]
        keymap = LEARNED.with_name("keymap.toml")
        keymap.write_text("\n".join(lines) + "\n")
        subprocess.run(
            ["ir-keytable", "-s", self.path.name, "-c", "-D", "350", "-P", "120", "-w", str(keymap)],
            check=True, capture_output=True, timeout=10,
        )  # fmt: skip
        # Loading a keymap also switches decoders, to the one it names.
        self.listen_to({decoder for _, decoder in codes.values()})

    def open(self) -> tuple[int, int]:
        """The raw codes, and the keyboard it is. While that is held, its keys go nowhere."""
        lirc = os.open(self._device("lirc*", "/dev/"), os.O_RDONLY | os.O_NONBLOCK)
        try:
            fcntl.ioctl(lirc, LIRC_SET_REC_MODE, struct.pack("I", LIRC_MODE_SCANCODE))
            keyboard = os.open(self._device("input*/event*", "/dev/input/"), os.O_RDONLY | os.O_NONBLOCK)
        except BaseException:
            os.close(lirc)
            raise
        try:
            fcntl.ioctl(keyboard, EVIOCGRAB, 1)
        except BaseException:
            os.close(lirc)
            os.close(keyboard)
            raise
        return lirc, keyboard


def base() -> dict[int, tuple[str, str]]:
    if not BASE.exists():
        return {}
    return {
        int(code, 0): (key, part["protocol"])
        for part in tomllib.loads(BASE.read_text())["protocols"]
        for code, key in part["scancodes"].items()
    }


def learned() -> dict[int, tuple[str, str]]:
    try:
        return {int(code, 0): (key, decoder) for code, (key, decoder) in json.loads(LEARNED.read_text()).items()}
    except (FileNotFoundError, ValueError):
        return {}


def keep(codes: dict[int, tuple[str, str]]) -> None:
    fresh = LEARNED.with_suffix(".new")
    fresh.write_text(json.dumps({f"{code:#x}": pair for code, pair in codes.items()}))
    fresh.replace(LEARNED)


def read_buttons(body: object) -> dict[int, tuple[str, str]]:
    """What the app sent. Raises ValueError for anything else."""
    if not isinstance(body, dict) or not body:
        raise ValueError("no buttons")
    codes = {}
    for button, press in body.items():
        if button not in KEYS or not isinstance(press, dict) or press.get("protocol") not in DECODERS.values():
            raise ValueError("unknown button")
        code = int(str(press.get("code")), 16)
        if not 0 <= code < 2**32:
            raise ValueError("unknown code")
        codes[code] = (KEYS[button], press["protocol"])
    return codes


class Learning:
    """One app learns at a time. A new one takes over."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.turn = 0
        self.changing = threading.Lock()

    def start(self) -> int:
        self.turn += 1
        return self.turn


learning = Learning()


class Handler(BaseHTTPRequestHandler):
    receiver: Receiver | None = None

    def log_message(self, *_: object) -> None:
        pass

    def allowed(self) -> bool:
        # Any page open in this browser can reach this. Only Spilled may use it.
        host = self.headers.get("Host", "").rsplit(":", 1)[0]
        if self.headers.get("Origin") in ORIGINS and host in ("127.0.0.1", "localhost"):
            return True
        self.send_error(403)
        return False

    def head(self, status: int, kind: str | None = None, length: int | None = 0) -> None:
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")
        if kind:
            self.send_header("Content-Type", kind)
        if length is not None:
            self.send_header("Content-Length", str(length))
        self.end_headers()

    def json(self, status: int, data: object) -> None:
        body = json.dumps(data).encode()
        self.head(status, "application/json", len(body))
        self.wfile.write(body)

    def status(self) -> None:
        self.json(200, {"receiver": self.receiver is not None, "learned": len(learned())})

    def do_OPTIONS(self) -> None:
        if self.allowed():
            self.head(204)

    def do_GET(self) -> None:
        if not self.allowed():
            return
        if self.path == "/":
            self.status()
        elif self.path == "/learn" and self.receiver:
            self.learn(self.receiver)
        else:
            self.head(404)

    def learn(self, receiver: Receiver) -> None:
        turn = learning.start()
        with learning.lock:
            lirc, keyboard = receiver.open()
            try:
                receiver.listen_to(set(DECODERS.values()))
                self.head(200, "text/event-stream", None)
                self.wfile.write(b": ready\n\n")
                presses, until = Presses(), time.monotonic() + LONGEST
                while turn == learning.turn and time.monotonic() < until:
                    ready, _, _ = select.select([lirc, self.connection], [], [], 0.2)
                    if self.connection in ready:
                        break  # The app has gone.
                    if lirc not in ready:
                        continue
                    records = os.read(lirc, SCANCODE.size * 32)
                    for at in range(0, len(records) - SCANCODE.size + 1, SCANCODE.size):
                        press = presses.take(records[at : at + SCANCODE.size], time.monotonic())
                        if press:
                            self.wfile.write(f"data: {json.dumps(press)}\n\n".encode())
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                os.close(keyboard)
                os.close(lirc)
                self.close_connection = True
                # Back to listening only for what is known.
                with learning.changing:
                    receiver.listen_to({decoder for _, decoder in (base() | learned()).values()})

    def do_POST(self) -> None:
        if not self.allowed():
            return
        if self.path != "/keys" or not self.receiver:
            return self.head(404)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if length > 10_000:
                raise ValueError("too long")
            codes = read_buttons(json.loads(self.rfile.read(length)))
        except (ValueError, TypeError):
            return self.head(400)
        self.change(learned() | codes)

    def do_DELETE(self) -> None:
        if not self.allowed():
            return
        if self.path != "/keys" or not self.receiver:
            return self.head(404)
        self.change({})

    def change(self, codes: dict[int, tuple[str, str]]) -> None:
        with learning.changing:
            try:
                self.receiver.load(base() | codes)
            except (OSError, subprocess.SubprocessError) as error:
                print(f"The keymap didn't load: {error}", file=sys.stderr)
                return self.head(500)
            keep(codes)
        self.status()


def main() -> None:
    # The receiver can take a moment to appear after the computer starts.
    for _ in range(20):
        Handler.receiver = Receiver.find()
        if Handler.receiver:
            break
        time.sleep(0.5)
    if Handler.receiver and learned():
        Handler.receiver.load(base() | learned())
    ThreadingHTTPServer.daemon_threads = True
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
