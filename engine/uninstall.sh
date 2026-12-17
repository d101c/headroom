#!/bin/bash
# sudo engine/uninstall.sh — removes scx_lavd and scx_loader; the kernel's own scheduler takes over.
set -u
[ "$(id -u)" = 0 ] || { echo "Run me with sudo."; exit 1; }
systemctl disable --now scx_loader.service 2>/dev/null
rm -f /usr/bin/scx_lavd /usr/bin/scx_loader /usr/bin/scxctl /etc/scx_loader.toml \
      /usr/lib/systemd/system/scx_loader.service \
      /usr/share/dbus-1/system.d/org.scx.Loader.conf \
      /usr/share/dbus-1/system-services/org.scx.Loader.service \
      /usr/share/dbus-1/interfaces/org.scx.Loader.xml \
      /usr/share/polkit-1/actions/org.scx.Loader.policy
rm -rf /usr/share/scx_loader
systemctl daemon-reload
echo "scheduler: $(cat /sys/kernel/sched_ext/state)"
