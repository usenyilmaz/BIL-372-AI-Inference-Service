#!/usr/bin/env bash
# llama.cpp'yi WSL (Ubuntu) içine kurar: resmî GitHub sürümünden Linux CPU derlemesi, ~/llama.cpp/<sürüm>/.
# Kuruluysa hiçbir şey yapmaz. sudo gerekmez: libgomp eksikse Ubuntu arşivinden paket indirilip ~/llama.cpp/lib'e açılır.
# run-local.ps1 çağırır; tek başına da çalışır:  wsl -d Ubuntu -- bash deploy/wsl/install-llama.sh
set -euo pipefail
BUILD="${LLAMA_BUILD:-b12844}"          # bu projede denenmiş sürüm; değiştirmek için LLAMA_BUILD=bNNNNN
LLAMA_HOME="${LLAMA_HOME:-$HOME/llama.cpp}"
URL="https://github.com/ggml-org/llama.cpp/releases/download/$BUILD/llama-$BUILD-bin-ubuntu-x64.tar.gz"

if [ -x "$LLAMA_HOME/current/llama-server" ]; then
  echo "llama.cpp kurulu: $(readlink -f "$LLAMA_HOME/current")"
else
  echo "llama.cpp $BUILD indiriliyor (~24 MB): $URL"
  mkdir -p "$LLAMA_HOME/$BUILD"
  TMP=$(mktemp -d)
  curl -fsSL "$URL" -o "$TMP/llama.tar.gz"
  tar -xzf "$TMP/llama.tar.gz" -C "$LLAMA_HOME/$BUILD"
  rm -rf "$TMP"
  SERVER=$(find "$LLAMA_HOME/$BUILD" -name llama-server -type f | head -1)
  [ -n "$SERVER" ] || { echo "llama-server arşivde bulunamadı" >&2; exit 1; }
  ln -sfn "$(dirname "$SERVER")" "$LLAMA_HOME/current"
  echo "kuruldu: $(dirname "$SERVER")"
fi

# OpenMP çalışma kitaplığı: sistemde ya da ~/llama.cpp/lib'de yoksa sudo'suz kur.
if ! ldconfig -p | grep -q 'libgomp.so.1' && [ ! -e "$LLAMA_HOME/lib/libgomp.so.1" ]; then
  echo "libgomp1 indiriliyor (Ubuntu arşivi, sudo'suz)"
  TMP=$(mktemp -d)
  (cd "$TMP" && apt-get download libgomp1 >/dev/null && dpkg-deb -x ./libgomp1_*.deb x)
  mkdir -p "$LLAMA_HOME/lib"
  cp -a "$TMP"/x/usr/lib/x86_64-linux-gnu/libgomp.so.1* "$LLAMA_HOME/lib/"
  rm -rf "$TMP"
fi

LD_LIBRARY_PATH="$LLAMA_HOME/current:$LLAMA_HOME/lib" "$LLAMA_HOME/current/llama-server" --version 2>&1 | head -1
