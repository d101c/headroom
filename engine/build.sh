#!/usr/bin/env bash
# Builds scx_lavd (sched-ext/scx) and scx_loader (sched-ext/scx-loader) from
# their release tags in a throw-away Debian container, into engine/dist.
# Needs Docker and nothing else on the host. Then: sudo engine/install.sh
set -euo pipefail
SCX=v1.1.5
LOADER=v1.2.0
D="$(cd "$(dirname "$0")" && pwd)/dist"
mkdir -p "$D"
# seccomp=unconfined: older Docker releases block system calls that the
# container's apt and cargo need.
docker run --rm --security-opt seccomp=unconfined -v "$D":/out debian:13 bash -ec "
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
    clang llvm libelf-dev zlib1g-dev libseccomp-dev libzstd-dev libdbus-1-dev \
    pkg-config make git curl ca-certificates gcc libc6-dev protobuf-compiler bpftool >/dev/null
curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal -q
. \$HOME/.cargo/env
git clone -q --depth 1 --branch $SCX https://github.com/sched-ext/scx /scx
(cd /scx && cargo build --release -p scx_lavd && cp target/release/scx_lavd /out/)
git clone -q --depth 1 --branch $LOADER https://github.com/sched-ext/scx-loader /loader
cd /loader && cargo build --release
rm -rf /out/root && cargo xtask install --destdir /out/root
cp target/release/scx_loader target/release/scxctl /out/
chown -R $(id -u):$(id -g) /out
"
ls -l "$D"/scx_lavd "$D"/scx_loader
