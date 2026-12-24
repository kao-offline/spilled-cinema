# Infrared helper

A browser only hears buttons that already are keys. This runs beside it on a Linux computer with an infrared receiver, such as a Raspberry Pi in an Argon case, and lets Spilled learn any remote: Settings › Devices › Set up a remote, in TV mode.

- While Spilled is learning, it passes on the raw code of each button, and the remote's keys go nowhere else.
- Then it loads the buttons into the kernel. From there the remote is a keyboard, in every app, and stays one after a restart.
- What the receiver was set up with keeps working. "Forget my remote" goes back to just that.
- It only listens on `127.0.0.1:8766`, and only answers pages from `SPILLED_ORIGINS`.

It understands NEC (also Samsung and LG), RC-5, RC-6, Sony, JVC, Sanyo, Sharp and RC-MM, as far as the kernel has them. Remotes that work over Bluetooth or radio don't use it.

## Install

Needs Python 3.11 and `ir-keytable`. Put the addresses Spilled is opened at into `spilled-ir.service` first.

```sh
sudo install -D -m 755 spilled_ir.py /usr/local/libexec/spilled_ir.py
sudo install -m 644 spilled-ir.service /etc/systemd/system/
sudo systemctl enable --now spilled-ir
```

To remove it: `sudo systemctl disable --now spilled-ir`, then restart the computer.

## Test

`python3 -m unittest` in this folder, on Linux. No receiver needed.
