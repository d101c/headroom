<img src="docs/icon.png" width="96" align="right" alt="">

# Headroom

A GNOME Shell extension that keeps the desktop responsive when the computer is
busy, and explains every setting it offers.

It adds one switch, **Responsive Under Load**, to the Power Mode menu of Quick
Settings. The switch turns a [sched_ext](https://github.com/sched-ext/scx)
scheduler, `scx_lavd`, on and off. Its preferences explain what that scheduler,
compressed memory (zram), BBR and x86-64-v3 packages do, show which are active
on your computer, and let you measure the desktop before and after a change.

## Why

A desktop that stutters is rarely short of power. It is usually waiting in a
queue that is ordered badly:

- **Who runs first.** The kernel gives every program a fair share of the
  processor, so under a heavy computation the desktop waits like the others.
  `scx_lavd` lets tasks that wake up often for short jobs go first.
- **What happens when memory is full.** The overflow goes to the disk, which is
  slow. zram keeps it in memory, compressed.

Measured on a ThinkPad X1 Yoga (i7-8565U, 4 cores, SATA SSD, GNOME 51), with 16
busy loops running, over 45 seconds:

| | Hold-ups of the Shell's main loop (8 ms or more) |
|---|---|
| Kernel scheduler | 250 to 900 |
| `scx_lavd` | 0 to 3 |

and, for a program that needs 2 GB in a 700 MB memory limit, about 14 times
more page accesses per second with zram than with a swap file on the SSD.

Kyber, the performance power profile and `scx_bpfland` showed no gain on that
machine; the preferences say so.

## Requirements

- GNOME Shell 51.
- A kernel with sched_ext: Linux 6.12 or later, built with
  `CONFIG_SCHED_CLASS_EXT`. Check with `ls /sys/kernel/sched_ext`.
- `scx_lavd` and `scx_loader` (below).

Without them the switch is greyed out; the explanations and the measurement
still work.

## Installing the scheduler

The extension does not ship or start any program. It talks over D-Bus to
[scx_loader](https://github.com/sched-ext/scx-loader), the loader service of the
sched-ext project, which starts the scheduler and asks polkit for an
administrator password when you flip the switch.

If your distribution packages the sched-ext schedulers and `scx_loader`, install
those packages and enable `scx_loader.service`.

Otherwise, `engine/` builds both from their release tags in a throw-away
container (Docker is the only thing needed on the host):

```sh
engine/build.sh
sudo engine/install.sh      # undo: sudo engine/uninstall.sh
```

`install.sh` puts `scx_lavd`, `scx_loader` and `scxctl` in `/usr/bin`, installs
the loader's service, D-Bus and polkit files, and writes `/etc/scx_loader.toml`
so that `scx_lavd` starts at boot and follows the desktop's power profile.

## Installing the extension

```sh
./pack.sh
gnome-extensions install --force headroom@griffit.gmail.com.shell-extension.zip
```

Log out and back in, then `gnome-extensions enable headroom@griffit.gmail.com`.

## The measurement

For 30 seconds the Shell sets itself a timer every 4 ms and notes how late each
one fires. A timer more than 8 ms late is a hold-up: the main loop was busy, or
the kernel did not give the Shell a processor in time. "Under load" starts two
`sha256sum /dev/zero` per processor thread for the duration.

## Development

`tests/shell.sh` loads the packed extension in a headless Shell kept apart from
the real session: enable, a measurement, the Power Mode menu, the preferences
window, disable, enable again.

GPL-2.0-or-later.
