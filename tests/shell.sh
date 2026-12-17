#!/usr/bin/env bash
# Loads the packed extension in a headless GNOME Shell kept apart from the real
# session: enable, a measurement, the preferences window, disable, enable again.
# Fails on any line of the Shell's log that names the extension.
set -u
START="$(date "+%Y-%m-%d %H:%M:%S")"
R="$(cd "$(dirname "$0")/.." && pwd)"; U=headroom@griffit.gmail.com
T=$(mktemp -d /tmp/headroom.XXXX); mkdir -p "$T/rt" "$T/data/gnome-shell/extensions/$U"; chmod 700 "$T/rt"
unzip -q "$R/$U.shell-extension.zip" -d "$T/data/gnome-shell/extensions/$U"
glib-compile-schemas "$T/data/gnome-shell/extensions/$U/schemas"   # what "gnome-extensions install" does
cat > "$T/inner.sh" <<IN
gsettings set org.gnome.shell disable-user-extensions false
gnome-shell --unsafe-mode --headless --wayland --no-x11 --virtual-monitor 1280x800 --wayland-display=wayland-hr > "$T/shell.log" 2>&1 &
SH=\$!; sleep 12
S="gsettings --schemadir $T/data/gnome-shell/extensions/$U/schemas"
gnome-extensions enable $U; sleep 3
gnome-extensions info $U | grep -E "State|Enabled|État|Activé"
\$S set org.gnome.shell.extensions.headroom probe-request "('t1', uint32 3)"; sleep 5
echo "probe: \$(\$S get org.gnome.shell.extensions.headroom probe-result)"
echo "menu: \$(gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "Main.panel.statusArea.quickSettings._powerProfiles.quickSettingsItems[0].menu._getMenuItems().map(i => i.label?.text ?? '-').join(' | ')")"
WAYLAND_DISPLAY=wayland-hr gnome-extensions prefs $U; sleep 8
gnome-extensions disable $U; sleep 2; gnome-extensions enable $U; sleep 2; gnome-extensions disable $U; sleep 1
kill \$SH; wait \$SH 2>/dev/null
IN
env -u WAYLAND_DISPLAY -u DISPLAY -u DBUS_SESSION_BUS_ADDRESS -u LD_LIBRARY_PATH \
  HOME="$T" XDG_CONFIG_HOME="$T/config" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" XDG_RUNTIME_DIR="$T/rt" \
  GSETTINGS_BACKEND=dconf dbus-run-session -- bash "$T/inner.sh" > "$T/session.log" 2>&1
grep -E "^ +(State|Enabled)|^probe:" "$T/session.log"
grep -E "JS ERROR|prefs.js|system.js" "$T/session.log" | head -20
grep -E "^menu:" "$T/session.log"
# Showing the state must never be taken for a request to the loader.
after=$(journalctl -b --no-pager --since "$START" | grep -c "Got event to switch scheduler\|Got event to stop")
echo "loader requests during the test: $after"
echo "--- log lines naming the extension or a JS error:"
grep -i -E "headroom|JS ERROR|SyntaxError|TypeError|ReferenceError" "$T/shell.log" | head -20
bad=$(cat "$T/shell.log" "$T/session.log" | grep -c -E "JS ERROR|Extension headroom@"); rm -rf "$T"
[ "$bad" = 0 ] && [ "$after" = 0 ] && echo "PASS" || { echo "FAIL"; exit 1; }
