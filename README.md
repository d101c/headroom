# Headroom

A GNOME Shell extension that keeps the desktop responsive when the computer is
busy, and explains each setting it offers.

- `extension/` — the extension (GJS only). Quick Settings toggle for a sched_ext
  scheduler through scx_loader's D-Bus interface, preferences that explain each
  setting and show its state, and a before/after measurement of the Shell's
  main loop.
- `engine/` — build output of [scx_loader](https://github.com/sched-ext/scx-loader)
  1.2.0 and the scripts that install it on this machine. Not part of the zip.
- `tests/shell.sh` — loads the packed extension in a headless Shell.

Build with `./pack.sh`; measurements that led here are in `../speed-lab/out`.
