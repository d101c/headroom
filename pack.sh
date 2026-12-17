#!/usr/bin/env bash
# Builds headroom@griffit.gmail.com.shell-extension.zip in the repo root.
# Install it with: gnome-extensions install --force <zip>
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$REPO/extension"
DOMAIN="headroom"

for po in "$SRC"/po/*.po; do
    [ -e "$po" ] || continue
    dest="$SRC/locale/$(basename "$po" .po)/LC_MESSAGES"
    mkdir -p "$dest"
    msgfmt --check "$po" -o "$dest/$DOMAIN.mo"
done

gnome-extensions pack "$SRC" \
  --extra-source=system.js \
  --extra-source=probe.js \
  --extra-source=LICENSE \
  --schema=schemas/org.gnome.shell.extensions.headroom.gschema.xml \
  --podir=po \
  --gettext-domain="$DOMAIN" \
  --out-dir="$REPO" \
  --force

echo "Built: $REPO/headroom@griffit.gmail.com.shell-extension.zip"
