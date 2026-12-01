# Raspberry Pi 5 kurulumu

UKUŞ'un beta sürümünü Raspberry Pi 5 (8 GB) üzerinde çalıştırmak için adım adım rehber. Sonunda üç servis Pi açılınca kendiliğinden başlar:

| Servis | Nasıl çalışır? | Adres |
| --- | --- | --- |
| MySQL 8.4 | Docker (`deploy/docker-compose.yml`) | `127.0.0.1:3306` (dışarı kapalı) |
| `llama-server` (Qwen3-0.6B) | systemd (`deploy/systemd/llama-server.service`) | `127.0.0.1:8080` (dışarı kapalı) |
| UKUŞ API + arayüz | systemd (`deploy/systemd/ukus-api.service`) | `http://<pi-ip>:8000` |

Bütün veriler 512 GB M.2 SSD'de tutulur: MySQL verisi, llama.cpp, model dosyası ve uygulama. SD kart sadece işletim sistemini taşır. Aşağıdaki yollar SSD'nin `/mnt/ssd`'ye bağlandığını varsayar; farklıysa servis dosyalarındaki yolları da değiştir.

> Bu rehber ve `deploy/` dosyaları Sprint 2 (Y6) için yazıldı. Pi üzerinde ilk uçtan uca deneme sprintin 13–15. günlerindedir; bulunan farklar buraya işlenir.

## 1. İşletim sistemi ve SSD

1. **Raspberry Pi OS (64-bit)** kur (Raspberry Pi Imager). 32-bit sürüm olmaz: llama.cpp ARM64 derlemesi ve `mysql:8.4` imajı 64-bit ister.
2. SSD'yi bağla ve kalıcı yap:

   ```bash
   lsblk                                   # SSD'nin adını bul, ör. nvme0n1p1
   sudo mkdir -p /mnt/ssd
   sudo blkid /dev/nvme0n1p1               # UUID'yi kopyala
   echo 'UUID=<uuid> /mnt/ssd ext4 defaults,noatime 0 2' | sudo tee -a /etc/fstab
   sudo mount -a && df -h /mnt/ssd
   ```

3. Sistem paketleri ve servis kullanıcısı:

   ```bash
   sudo apt update && sudo apt full-upgrade -y
   sudo apt install -y git python3 python3-venv build-essential cmake libcurl4-openssl-dev default-mysql-client
   curl -fsSL https://get.docker.com | sudo sh
   sudo useradd --system --create-home --shell /usr/sbin/nologin ukus
   sudo mkdir -p /mnt/ssd/ukus/{mysql,models} && sudo chown -R ukus:ukus /mnt/ssd/ukus
   ```

   Raspberry Pi OS depolarındaki istemci MariaDB'nin istemcisi olabilir; kurulum betiği (`tools/db_setup.py`) onunla da çalışır. Sunucu ise mutlaka Docker'daki MySQL 8.4'tür: MariaDB bu şemayla birebir uyumlu değil (CHECK, üretilmiş sütun, `CAST(... AS BINARY)`).

## 2. MySQL (Docker)

```bash
sudo mkdir -p /etc/ukus
openssl rand -base64 24 | sudo tee /etc/ukus/mysql_root_password >/dev/null
sudo chmod 600 /etc/ukus/mysql_root_password
sudo git clone https://github.com/usenyilmaz/BIL-372-AI-Inference-Service.git /mnt/ssd/ukus/app
sudo chown -R ukus:ukus /mnt/ssd/ukus/app
cd /mnt/ssd/ukus/app
sudo docker compose -f deploy/docker-compose.yml up -d
sudo docker compose -f deploy/docker-compose.yml ps     # STATUS "healthy" olana kadar bekle (ilk açılış 1-2 dk)
```

`restart: unless-stopped` sayesinde konteyner Pi her açıldığında Docker ile birlikte başlar. Bellek: `innodb_buffer_pool_size` 256 MB; gerekirse `deploy/docker-compose.yml`'de 512 MB'a çıkar.

## 3. Uygulama ve veritabanı şeması

```bash
cd /mnt/ssd/ukus/app
sudo -u ukus python3 -m venv .venv
sudo -u ukus .venv/bin/pip install -r requirements.txt
sudo -u ukus cp .env.example .env && sudo chmod 600 .env
sudo -u ukus nano .env
```

`.env` içinde en az şunları doldur:

| Değişken | Değer |
| --- | --- |
| `HOST`, `PORT` | `0.0.0.0`, `8000` (servis dosyası zaten bu değerlerle başlatır) |
| `MYSQL_USER`, `MYSQL_PWD` | Uygulama hesabı (`ukus_app`, aşağıda). İlk denemede `root` ve `/etc/ukus/mysql_root_password` içeriği de olur. |
| `SESSION_SECRET` | `python3 -c "import secrets; print(secrets.token_urlsafe(48))"` çıktısı |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` | Platform yöneticisi; özet için `.env.example`'daki komut |
| `LLM_BASE_URL`, `LLM_MODEL` | `http://127.0.0.1:8080/v1`, `qwen3-0.6b` |

Şemayı kur (19 tablo, yordamlar, örnek veriler):

```bash
MYSQL_SETUP_PWD="$(sudo cat /etc/ukus/mysql_root_password)" sudo -E -u ukus .venv/bin/python -m tools.db_setup --reset
```

Örnek veri istemiyorsan `--no-seed` ekle. Siteyi dolu görmek için `--demo` ekle (README > Demo verisi). Uygulama hesabı (`ukus_app`, sadece gereken izinler) `db/security/ukus_app.sql` dosyasındadır: root ile bir kez çalıştırılır ve üretilen parola `.env`'deki `MYSQL_PWD`'ye yazılır.

## 4. llama.cpp ve Qwen3-0.6B

```bash
sudo -u ukus git clone --depth 1 https://github.com/ggml-org/llama.cpp /mnt/ssd/ukus/llama.cpp
cd /mnt/ssd/ukus/llama.cpp
sudo -u ukus cmake -B build -DCMAKE_BUILD_TYPE=Release -DLLAMA_CURL=ON
sudo -u ukus cmake --build build --config Release -j4 --target llama-server   # Pi 5'te ~10-20 dk
```

Elle bir kez dene (model `/mnt/ssd/ukus/models` altına iner, < 1 GB):

```bash
sudo -u ukus env LLAMA_CACHE=/mnt/ssd/ukus/models ./build/bin/llama-server -hf Qwen/Qwen3-0.6B-GGUF:Q8_0 --host 127.0.0.1 --port 8080 -c 4096 --parallel 2
curl -s http://127.0.0.1:8080/v1/models     # başka bir terminalde; model listesi dönmeli. Sonra Ctrl+C.
```

Qwen3'ün "düşünme" modunu kapatma ve akış (SSE) backend'dedir (`backend/inference/`); `llama-server` ayarı değişirse servis dosyası da güncellenir.

## 5. Servisler

```bash
cd /mnt/ssd/ukus/app
sudo cp deploy/systemd/llama-server.service deploy/systemd/ukus-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now llama-server ukus-api
systemctl status llama-server ukus-api --no-pager
curl -s http://127.0.0.1:8000/api/health    # {"ok":true,"database":"ok","llm":"ok"}
```

Ağdaki bir bilgisayardan **http://&lt;pi-ip&gt;:8000** aç (`hostname -I` Pi'nin adresini verir). Günlükler: `journalctl -u ukus-api -f`, `journalctl -u llama-server -f`, `sudo docker logs -f ukus-mysql`.

**Kabul:** `sudo reboot` sonrası, hiçbir komut çalıştırmadan `/api/health` yeniden `ok` döner ve önceki veriler (hesaplar, bakiye, faturalar) durur.

## 6. Güncelleme

```bash
cd /mnt/ssd/ukus/app
sudo -u ukus git pull
sudo -u ukus .venv/bin/pip install -r requirements.txt
sudo systemctl restart ukus-api
```

Şema değiştiyse (yeni sütun/yordam) ilgili PR'da yazan yükseltme adımı uygulanır. `tools.db_setup --reset` **bütün veriyi siler**; sadece demo verisine dönmek için kullan.

## 7. Bellek bütçesi (8 GB)

| Bileşen | Yaklaşık |
| --- | --- |
| MySQL | 0.5–1 GB |
| FastAPI | 0.2 GB |
| `llama-server` + Qwen3-0.6B | 1–1.5 GB |
| Pi'deki diğer sunucular | ~4.5 GB |

Sıkışırsa sırasıyla: `llama-server`'da `-c 2048`, `--parallel 1`; MySQL'de `--innodb-buffer-pool-size=128M`. Durumu `free -h` ve `docker stats` ile izle.

## 8. Yedekleme (isteğe bağlı, G3)

```bash
sudo mkdir -p /mnt/ssd/ukus/backup
echo '30 3 * * * root docker exec ukus-mysql sh -c '"'"'mysqldump -uroot -p"$(cat /run/secrets/mysql_root_password)" --single-transaction --routines --triggers --events ukus'"'"' | gzip > /mnt/ssd/ukus/backup/ukus-$(date +\%F).sql.gz' | sudo tee /etc/cron.d/ukus-backup
```

## Sorun giderme

| Belirti | Çözüm |
| --- | --- |
| `/api/health` → `"database":"error"` | `sudo docker compose -f deploy/docker-compose.yml ps` ile konteynerin `healthy` olduğuna bak; `.env`'deki `MYSQL_*` değerlerini kontrol et. |
| `/api/health` → `"llm":"error"` | `systemctl status llama-server`; ilk açılışta model indiriliyor olabilir (`journalctl -u llama-server`). |
| Servis `status=203/EXEC` | Servis dosyasındaki yol yanlış (`/mnt/ssd/ukus/...`); `ls` ile dosyanın varlığına bak. |
| Yanıtlar çok yavaş | `--parallel` ve `-c` düşür; aynı anda tek istek Pi için en hızlısıdır. |
| `exec format error` (Docker) | 32-bit işletim sistemi; 64-bit Raspberry Pi OS kur. |
