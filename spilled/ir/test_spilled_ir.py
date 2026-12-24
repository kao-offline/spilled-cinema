import json
import os
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import spilled_ir as ir

ORIGIN = "http://spilled.test"
NEC, RC5 = 9, 2


def record(code: int, proto: int = NEC, flags: int = 0) -> bytes:
    return ir.SCANCODE.pack(0, flags, proto, 0, code)


class PressesTest(unittest.TestCase):
    def test_a_held_button_is_one_press(self) -> None:
        presses = ir.Presses()
        self.assertEqual(presses.take(record(0xFF53AC), 1), {"code": "0xff53ac", "protocol": "nec"})
        for n in range(1, 20):
            self.assertIsNone(presses.take(record(0xFF53AC, flags=ir.LIRC_REPEAT), 1 + n * 0.11))
        self.assertIsNotNone(presses.take(record(0xFF53AC), 4))

    def test_remotes_that_send_everything_again(self) -> None:
        presses = ir.Presses()
        self.assertIsNotNone(presses.take(record(5, RC5), 1))
        self.assertIsNone(presses.take(record(5, RC5), 1.11))
        self.assertIsNone(presses.take(record(5, RC5), 1.22))
        self.assertIsNotNone(presses.take(record(6, RC5), 1.4))

    def test_one_signal_read_twice(self) -> None:
        presses = ir.Presses()
        self.assertIsNotNone(presses.take(record(5), 1))
        self.assertIsNone(presses.take(record(77, RC5), 1.01))


class DecodersTest(unittest.TestCase):
    def test_all_of_them_are_switched_on_together(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            protocols = Path(folder, "protocols")
            protocols.write_text("rc-5 [nec] sony xmp [lirc]\n")
            ir.Receiver(Path(folder)).listen_to({"nec", "sony", "rc-mm"})
            self.assertEqual(protocols.read_text(), "none +nec +sony")


class FakeReceiver:
    """A pipe instead of the infrared receiver."""

    def __init__(self) -> None:
        self.loaded: dict = {}
        self.decoders: set[str] = set()
        self.signal = -1

    def listen_to(self, decoders: set[str]) -> None:
        self.decoders = decoders

    def load(self, codes: dict) -> None:
        self.loaded = codes

    def open(self) -> tuple[int, int]:
        lirc, self.signal = os.pipe()
        return lirc, os.open(os.devnull, os.O_RDONLY)


class ServerTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        base = Path(folder.name, "base.toml")
        base.write_text('[[protocols]]\nname="a"\nprotocol="nec"\n[protocols.scancodes]\n0x1="KEY_UP"\n0x2="KEY_DOWN"\n')
        for name, value in (("BASE", base), ("LEARNED", Path(folder.name, "learned.json")), ("ORIGINS", {ORIGIN})):
            patch = mock.patch.object(ir, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.receiver = FakeReceiver()
        handler = type("Handler", (ir.Handler,), {"receiver": self.receiver})
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def ask(self, method: str, path: str, body: object = None, **headers: str):
        connection = HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        self.addCleanup(connection.close)
        connection.request(method, path, json.dumps(body) if body is not None else None, {"Origin": ORIGIN} | headers)
        return connection.getresponse()

    def test_only_spilled_may_use_it(self) -> None:
        self.assertEqual(self.ask("GET", "/", Origin="http://other.test").status, 403)
        self.assertEqual(self.ask("GET", "/", Host="other.test:8766").status, 403)
        self.assertEqual(self.ask("GET", "/").status, 200)

    def test_learns_keeps_and_forgets(self) -> None:
        stream = self.ask("GET", "/learn")
        self.assertEqual(stream.readline(), b": ready\n")
        stream.readline()
        self.assertIn("rc-5", self.receiver.decoders)
        os.write(self.receiver.signal, record(0x2, RC5))
        self.assertEqual(json.loads(stream.readline()[6:]), {"code": "0x2", "protocol": "rc-5"})

        answer = self.ask("POST", "/keys", {"up": {"code": "0x2", "protocol": "rc-5"}})
        self.assertEqual(json.load(answer), {"receiver": True, "learned": 1})
        # The old remote still works, except for what the new one uses.
        self.assertEqual(self.receiver.loaded, {1: ("KEY_UP", "nec"), 2: ("KEY_UP", "rc-5")})
        self.assertEqual(ir.learned(), {2: ("KEY_UP", "rc-5")})

        self.assertEqual(json.load(self.ask("DELETE", "/keys"))["learned"], 0)
        self.assertEqual(self.receiver.loaded, {1: ("KEY_UP", "nec"), 2: ("KEY_DOWN", "nec")})

    def test_refuses_nonsense(self) -> None:
        for body in ([], {}, {"power": {"code": "0x1", "protocol": "nec"}}, {"up": {"code": "x", "protocol": "nec"}}, {"up": {"code": "0x1", "protocol": "?"}}, {"up": 1}):
            self.assertEqual(self.ask("POST", "/keys", body).status, 400, body)
        self.assertEqual(self.receiver.loaded, {})


if __name__ == "__main__":
    unittest.main()
