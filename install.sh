#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
command -v bun >/dev/null || { printf '%s\n' 'Требуется Bun 1.3.14 в PATH.' >&2; exit 1; }
command -v rg >/dev/null || { printf '%s\n' 'Требуется ripgrep в PATH.' >&2; exit 1; }
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) platform=darwin-arm64; checksum=3d7763725cb715690698cdb8fa3cc2a42fb564843871910a3e87cae343f09775 ;;
  Darwin-x86_64) platform=darwin-amd64; checksum=2082137d6dbadcb2732b172fe73648185d6a021d5b2862359e9c13bdbb3f3606 ;;
  Linux-x86_64) platform=linux-amd64; checksum=9362d7596ce4b06b1724f6e3e5aba8d1091c859c7ad41f70adacf6b390a39057 ;;
  Linux-aarch64) platform=linux-arm64; checksum=4152643d65fe4fa76f3013f9de3f7f2598023a887eee5ba8cc36169876b33522 ;;
  *) printf '%s\n' 'Платформа не поддерживается.' >&2; exit 1 ;;
esac
(cd "$ROOT/source" && bun install --frozen-lockfile)
dir="${XDG_DATA_HOME:-$HOME/.local/share}/claude-cli-portable"
mkdir -p "$dir"
archive="$dir/mux.tar.gz"
curl -fL "https://github.com/null-topology/claude-code-mux/releases/download/v0.21.2/claude-code-mux-$platform.tar.gz" -o "$archive"
actual="$(shasum -a 256 "$archive" | cut -d' ' -f1)"
[ "$actual" = "$checksum" ] || { printf '%s\n' 'Ошибка контрольной суммы mux.' >&2; exit 1; }
tar -xzf "$archive" -C "$dir" claude-code-mux
chmod u+x "$dir/claude-code-mux"
printf '%s\n' "Готово. Mux: $dir/claude-code-mux. Далее следуйте README.md."
