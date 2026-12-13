#!/bin/bash
#
# Installs the Battery Charge Limiter GNOME Shell extension.
#
#   ./install.sh            install system helper (sudo) + extension for this user
#   ./install.sh --uninstall
#
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UUID="battery-charge-limiter@local"
HELPER_DST=/usr/local/libexec/battery-charge-limiter-helper
POLICY_DST=/usr/share/polkit-1/actions/org.gnome.shell.extensions.battery-charge-limiter.policy
SERVICE_DST=/etc/systemd/system/battery-manager.service
CONF=/etc/battery-charge-limit

ok() { echo "$*  $(tput setaf 2 2>/dev/null)✓$(tput sgr0 2>/dev/null)"; }

if [ "$EUID" -eq 0 ]; then
    echo "Run this script as your normal user; it will ask for sudo when needed." >&2
    exit 1
fi

if [ "${1:-}" = "--uninstall" ]; then
    gnome-extensions disable "$UUID" 2>/dev/null || true
    gnome-extensions uninstall "$UUID" 2>/dev/null || true
    ok "Extension removed"
    sudo rm -f "$HELPER_DST" "$POLICY_DST"
    ok "Helper and polkit policy removed"
    echo "Note: $SERVICE_DST and $CONF were left in place so the limit still applies on boot."
    echo "      Remove them with: sudo systemctl disable --now battery-manager.service && sudo rm $SERVICE_DST $CONF"
    exit 0
fi

if ! ls /sys/class/power_supply/BAT*/charge_control_end_threshold >/dev/null 2>&1; then
    echo "Warning: no battery exposing charge_control_end_threshold was found." >&2
fi

# --- System part (root) ------------------------------------------------------
# Preserve the currently active limit so installing doesn't change anything.
current=$(cat /sys/class/power_supply/BAT*/charge_control_end_threshold 2>/dev/null | head -n1 || true)

sudo install -D -m 755 -o root -g root "$HERE/system/battery-charge-limiter-helper" "$HELPER_DST"
ok "Installed helper to $HELPER_DST"

sudo install -D -m 644 -o root -g root \
    "$HERE/system/org.gnome.shell.extensions.battery-charge-limiter.policy" "$POLICY_DST"
ok "Installed polkit policy"

if [ -n "$current" ] && [ ! -e "$CONF" ]; then
    echo "$current" | sudo tee "$CONF" >/dev/null
    sudo chmod 644 "$CONF"
    ok "Saved current limit ($current%) to $CONF"
fi

if command -v systemctl >/dev/null 2>&1; then
    sudo install -m 644 -o root -g root "$HERE/system/battery-manager.service" "$SERVICE_DST"
    sudo systemctl daemon-reload
    sudo systemctl enable battery-manager.service >/dev/null 2>&1
    ok "Installed and enabled battery-manager.service (limit persists across reboots)"
else
    echo "systemd not found: the limit will not be re-applied automatically on boot." >&2
fi

# --- User part ---------------------------------------------------------------
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
gnome-extensions pack "$HERE/$UUID" --force --out-dir="$tmp" >/dev/null
gnome-extensions install --force "$tmp/$UUID.shell-extension.zip"
glib-compile-schemas "${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID/schemas" 2>/dev/null || true
ok "Installed extension $UUID"

gnome-extensions enable "$UUID" 2>/dev/null && ok "Extension enabled" || true

echo
echo "Done. If the toggle does not appear yet, log out and back in"
echo "(GNOME on Wayland cannot reload newly installed extensions in-place)."
