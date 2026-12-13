# Battery Charge Limiter — GNOME Shell extension

> **Forked from [battery-charging-limiter-linux](https://github.com/sreejithag/battery-charging-limiter-linux)** (originally by Sreejith A G).
> This repository adapts the `charge_control_end_threshold` and `battery-manager.service` approach from that script into a native GNOME Shell Quick Settings extension.

Adds a **Charge Limit** toggle to GNOME Quick Settings. It looks and behaves like the built-in **Power Mode** toggle.

- **Click the toggle** to turn the limit on (uses your preferred level, 80% by default) or off (100%).
- **Click the arrow** to choose a level: 60 / 70 / 80 / 90% (your preferred level is added if it's different). The active level has a check mark.
- **Power Settings** opens GNOME Settings › Power.
- **Preferences** (Extensions app): set a custom maximum charge (20–99%) and an optional top bar icon that shows while charging is limited.

The limit is saved across reboots using the `battery-manager.service` systemd unit (compatible with the original `limitd.sh` script).

## Install

```bash
chmod +x install.sh
./install.sh
```

Then log out and back in (Wayland can't load a newly installed extension without restarting the session).

Uninstall with `./install.sh --uninstall`.

## How it works

The kernel's `/sys/class/power_supply/BAT*/charge_control_end_threshold` can only be written by root. So the extension doesn't write it directly. It calls `pkexec` on a small root helper that checks its input first:

| File | Installed to |
|---|---|
| `system/battery-charge-limiter-helper` | `/usr/local/libexec/` |
| `system/org.gnome.shell.extensions.battery-charge-limiter.policy` | `/usr/share/polkit-1/actions/` |
| `system/battery-manager.service` | `/etc/systemd/system/` |

The polkit policy lets the **active local session** run the helper without a password. Remote or inactive sessions still need admin authentication. The helper accepts only an integer from 1 to 100. It writes that value to the sysfs file and saves it in `/etc/battery-charge-limit`, which the systemd service re-applies at boot and after resume.

Tested on GNOME Shell 50 (Ubuntu). Should work on GNOME 45 and later.
