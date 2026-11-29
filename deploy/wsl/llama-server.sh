#!/usr/bin/env bash
# Windows'ta yerel LLM: llama.cpp llama-server'ı WSL (Ubuntu) içinde çalıştırır.
#
# Neden WSL: Windows 11'de Smart App Control açıkken llama.cpp'nin imzasız Windows derlemesi çalışmaz. WSL'deki
# Linux derlemesi çalışır ve WSL, 127.0.0.1:8080'i Windows'a yansıtır; uygulamanın .env'i değişmez
# (LLM_BASE_URL=http://127.0.0.1:8080/v1).
#
# Kurulum (bir kez, WSL içinde): llama.cpp sürümlerinden llama-<sürüm>-bin-ubuntu-x64.tar.gz'yi
# ~/llama.cpp/<sürüm>/ altına aç ve ~/llama.cpp/current'ı llama-server'ın klasörüne bağla. libgomp yoksa
# (sudo olmadan): apt-get download libgomp1 && dpkg-deb -x libgomp1_*.deb x && cp x/usr/lib/x86_64-linux-gnu/libgomp.so.1* ~/llama.cpp/lib/
#
# Çalıştırma (Windows PowerShell):  wsl -d Ubuntu -- bash deploy/wsl/llama-server.sh
# Model ilk çalıştırmada ~/llama.cpp/models'e iner (Qwen3-0.6B Q8_0, ~640 MB). Ayarlar Pi servisiyle aynıdır
# (deploy/systemd/llama-server.service): bağlam 4096, 2 paralel slot (.env: LLM_SLOTS=2).
set -euo pipefail
LLAMA_HOME="${LLAMA_HOME:-$HOME/llama.cpp}"
SERVER_DIR="$LLAMA_HOME/current"
if [ ! -x "$SERVER_DIR/llama-server" ]; then
  echo "llama-server bulunamadı: $SERVER_DIR/llama-server (dosyanın başındaki kuruluma bak)" >&2
  exit 1
fi
export LD_LIBRARY_PATH="$SERVER_DIR:$LLAMA_HOME/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export LLAMA_CACHE="${LLAMA_CACHE:-$LLAMA_HOME/models}"
exec "$SERVER_DIR/llama-server" -hf "${LLM_HF_MODEL:-Qwen/Qwen3-0.6B-GGUF:Q8_0}" \
  --host 127.0.0.1 --port "${LLM_PORT:-8080}" -c "${LLM_CONTEXT:-4096}" --parallel "${LLM_SLOTS:-2}"
