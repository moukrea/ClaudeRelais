#!/usr/bin/env bash
# Package the native executable, the window and offline notices. Never upload or tag here.
set -euo pipefail
export LC_ALL=C
[[ $# == 1 && ! -e $1 && ! -L $1 ]] || { echo 'Usage: scripts/package-linux.sh NEW_DIRECTORY' >&2; exit 1; }
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo 'Use a Linux x86_64 build host.' >&2; exit 1; }
out=$(realpath -m -- "$1")
cd "$(dirname "$0")/.."
target=x86_64-unknown-linux-musl
asset=claude-relais-linux-x86_64
app=claude-relais-app-linux-x86_64
version=$(node -p "require('./package.json').version")
grep -Fxq "version=$version" install.sh || { echo 'Check the installer version.' >&2; exit 1; }
export CC_x86_64_unknown_linux_musl="${CC_x86_64_unknown_linux_musl:-musl-gcc}"
command -v "$CC_x86_64_unknown_linux_musl" >/dev/null
command -v readelf >/dev/null
# Keep the builder's repository and registry paths out of panic locations.
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$HOME=/builder"$'\x1f'"--remap-path-prefix=$PWD=/src/ClaudeRelais"$'\x1f'"--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo"$'\x1f'"--remap-path-prefix=${CARGO_TARGET_DIR:-$PWD/target}=/build"
export CFLAGS_x86_64_unknown_linux_musl="-ffile-prefix-map=$HOME=/builder -ffile-prefix-map=$PWD=/src/ClaudeRelais -ffile-prefix-map=${CARGO_HOME:-$HOME/.cargo}=/cargo -ffile-prefix-map=${CARGO_TARGET_DIR:-$PWD/target}=/build"
npm run build:web
cargo build --locked --release --target "$target"
binary="${CARGO_TARGET_DIR:-target}/$target/release/claude-relais"
[[ $("$binary" --version) == "claude-relais $version" ]]
headers=$(readelf -l -d "$binary")
if grep -E 'INTERP|NEEDED' <<<"$headers"; then
  echo 'Expected a statically linked executable.' >&2
  exit 1
fi
# The window links to the GTK and WebKitGTK of the machine it runs on.
cargo build --locked --release -p claude-relais-app
window="${CARGO_TARGET_DIR:-target}/release/claude-relais-app"
[[ $("$window" --version) == "claude-relais-app $version" ]]
parent=$(dirname -- "$out")
mkdir -p -- "$parent"
stage=$(mktemp -d "$parent/.relais-dist.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
install -m 755 -- "$binary" "$stage/$asset"
install -m 755 -- "$window" "$stage/$app"
install -m 755 -- install.sh "$stage/"
install -m 644 -- LICENSE "$stage/"
node scripts/third-party.mjs "$target" > "$stage/THIRD_PARTY_NOTICES.txt"
(
  cd "$stage"
  sha256sum "$asset" "$app" install.sh LICENSE THIRD_PARTY_NOTICES.txt > SHA256SUMS
  sha256sum --check SHA256SUMS
)
mv -T -- "$stage" "$out"
printf 'Claude Relais %s · %s\n' "$version" "$out"
