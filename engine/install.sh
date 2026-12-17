#!/bin/bash
# sudo engine/install.sh
# Installs scx_loader (the sched-ext project's loader service) as built in
# engine/dist, makes scx_lavd its scheduler at boot, and retires the plain
# scx-lavd.service it replaces. Undo with: sudo engine/uninstall.sh
set -eu
[ "$(id -u)" = 0 ] || { echo "Run me with sudo."; exit 1; }
D="$(cd "$(dirname "$0")" && pwd)/dist"
command -v scx_lavd >/dev/null || { echo "scx_lavd is not installed."; exit 1; }

install -m 755 -o root -g root "$D/scx_loader" "$D/scxctl" /usr/bin/
cp -r --no-preserve=ownership "$D/root/usr/." /usr/
cat > /etc/scx_loader.toml <<'TOML'
default_sched = "scx_lavd"
default_mode = "Auto"

[scheds.scx_lavd]
# Follow the desktop's power profile.
auto_mode = ["--autopower"]
TOML
systemctl disable --now scx-lavd.service 2>/dev/null || true
systemctl daemon-reload
systemctl reload dbus 2>/dev/null || true
systemctl enable --now scx_loader.service
sleep 3
echo "scheduler: $(cat /sys/kernel/sched_ext/state) $(cat /sys/kernel/sched_ext/root/ops 2>/dev/null)"
