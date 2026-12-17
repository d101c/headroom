#!/bin/bash
# sudo engine/install.sh
# Installs what engine/build.sh built: the scx_lavd scheduler and scx_loader,
# the sched-ext project's loader service, with scx_lavd started at boot.
# Undo with: sudo engine/uninstall.sh
set -eu
[ "$(id -u)" = 0 ] || { echo "Run me with sudo."; exit 1; }
D="$(cd "$(dirname "$0")" && pwd)/dist"
[ -x "$D/scx_lavd" ] && [ -x "$D/scx_loader" ] || { echo "Run engine/build.sh first."; exit 1; }
[ -e /sys/kernel/sched_ext ] || { echo "This kernel has no sched_ext (Linux 6.12 or later is needed)."; exit 1; }

install -m 755 -o root -g root "$D/scx_lavd" "$D/scx_loader" "$D/scxctl" /usr/bin/
cp -r --no-preserve=ownership "$D/root/usr/." /usr/
cat > /etc/scx_loader.toml <<'TOML'
default_sched = "scx_lavd"
default_mode = "Auto"

[scheds.scx_lavd]
# Follow the desktop's power profile.
auto_mode = ["--autopower"]
TOML
systemctl daemon-reload
systemctl reload dbus 2>/dev/null || true
systemctl enable --now scx_loader.service
sleep 3
echo "scheduler: $(cat /sys/kernel/sched_ext/state) $(cat /sys/kernel/sched_ext/root/ops 2>/dev/null)"
