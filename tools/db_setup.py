"""Kurulum: veritabanını oluşturur, şemayı ve örnek verileri yükler.

    python -m tools.db_setup              # 'ukus' yoksa oluşturur; varsa durur
    python -m tools.db_setup --reset      # 'ukus'u silip yeniden kurar
    python -m tools.db_setup --database ukus_dev --no-seed
    python -m tools.db_setup --reset --sample   # seed'in üstüne siteyi dolduran örnek veri (db/sample/sample_data.sql)

Sıra: db/ altındaki numaralı şema dosyaları ad sırasıyla (00, 10, 2x, 30, 40, 50, 51 ...), sonra seed'ler
(anil -> ural -> yavuz), istenirse en sonda örnek veri. Yeni şema dosyası, bağlı olduğu dosyalardan büyük bir numarayla eklenir; bu araç değişmez.

Bağlantı: MYSQL_HOST, MYSQL_PORT (ortam ya da .env). Kurulum yönetici hesabıyla yapılır:
--user (varsayılan MYSQL_SETUP_USER ya da root). Parola MYSQL_SETUP_PWD'den okunur; yoksa sorulur
(terminal değilse MYSQL_PWD kullanılır). mysql istemcisi PATH'te değilse MYSQL_BIN ile gösterilir.
"""

import argparse
import getpass
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEEDS = ("anil_seed.sql", "ural_seed.sql", "yavuz_seed.sql")
SAMPLE = Path("sample") / "sample_data.sql"
NAME = re.compile(r"^[A-Za-z0-9_]{1,64}$")
# Şemadaki tablo sayısı: ara rapordaki 19 + normalizasyonla eklenen account, provider_endpoint, provider_application.
TABLES = 22


def plan(db_dir: Path = ROOT / "db", seed: bool = True, sample: bool = False) -> list[Path]:
    """Files to load, in order. Sample data builds on the seed accounts, so it is only added together with them."""
    files = sorted(p for p in db_dir.glob("*.sql") if re.match(r"^\d{2}_", p.name))
    if seed:
        files += [db_dir / "seed" / name for name in SEEDS if (db_dir / "seed" / name).is_file()]
        if sample:
            files.append(db_dir / SAMPLE)
    return files


def mysql_binary() -> str:
    explicit = os.environ.get("MYSQL_BIN")
    if explicit:
        return explicit
    found = shutil.which("mysql")
    if found:
        return found
    for candidate in (
        r"C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe",
        r"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe",
    ):
        if Path(candidate).is_file():
            return candidate
    sys.exit("mysql istemcisi bulunamadı. PATH'e ekle ya da MYSQL_BIN ile göster.")


class Client:
    def __init__(self, user: str, password: str):
        self.base = [
            mysql_binary(),
            "--no-defaults",
            "--protocol=tcp",
            "--default-character-set=utf8mb4",
            "--batch",
            "--skip-column-names",
            "--host=" + os.environ.get("MYSQL_HOST", "127.0.0.1"),
            "--port=" + os.environ.get("MYSQL_PORT", "3306"),
            "--user=" + user,
        ]
        self.env = {**os.environ, "MYSQL_PWD": password}

    def run(self, sql: str, database: str | None = None) -> str:
        result = subprocess.run(
            self.base + ([database] if database else []), input=sql.encode("utf8"), capture_output=True, env=self.env
        )
        if result.returncode:
            raise RuntimeError(result.stderr.decode("utf8", "replace").strip())
        return result.stdout.decode("utf8", "replace").strip()


def setup(database: str, reset: bool, seed: bool, user: str, password: str, sample: bool = False) -> int:
    if not NAME.match(database):
        sys.exit("Veritabanı adı yalnızca harf, rakam ve _ içerebilir.")
    client = Client(user, password)
    version = client.run("SELECT VERSION();")
    print(f"MySQL {version}")
    if not (version.startswith("8.4.") or version.startswith("8.0.")):
        print(f"UYARI: proje MySQL 8.4 hedefler ve 8.0.4x ile uyumludur; {version} denenmedi.")
    exists = client.run(f"SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = '{database}';") == "1"
    if exists and not reset:
        sys.exit(f"'{database}' zaten var. Silip yeniden kurmak için --reset ekle.")
    client.run(
        f"DROP DATABASE IF EXISTS `{database}`; "
        f"CREATE DATABASE `{database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
    )
    for path in plan(seed=seed, sample=sample):
        print("  ", path.relative_to(ROOT).as_posix())
        try:
            client.run(path.read_text(encoding="utf8"), database)
        except RuntimeError as error:
            sys.exit(f"{path.name} yüklenemedi:\n{error}")
    tables = client.run(
        "SELECT COUNT(*) FROM information_schema.tables "
        f"WHERE table_schema = '{database}' AND table_type = 'BASE TABLE';"
    )
    if tables != str(TABLES):  # sunucu henüz hazır değilken boş dönebilir: "tamam" deme
        print(
            f"HATA: '{database}' içinde {TABLES} tablo bekleniyordu, bulunan: {tables or 'yok'}. Sunucu hazır mı? Tekrar dene."
        )
        return 1
    print(f"Kurulum tamam: '{database}', {tables} tablo.")
    return 0


def main(argv=None) -> int:
    sys.path.insert(0, str(ROOT))
    from backend.config import load_dotenv

    load_dotenv()
    parser = argparse.ArgumentParser(description="UKUŞ veritabanı kurulumu")
    parser.add_argument("--database", default=os.environ.get("MYSQL_DATABASE", "ukus"))
    parser.add_argument("--reset", action="store_true", help="veritabanı varsa silip yeniden kur")
    parser.add_argument("--no-seed", action="store_true", help="örnek verileri yükleme")
    parser.add_argument(
        "--sample", action="store_true", help="seed'in üstüne örnek veri yükle (db/sample/sample_data.sql)"
    )
    parser.add_argument("--user", default=os.environ.get("MYSQL_SETUP_USER", "root"))
    args = parser.parse_args(argv)
    password = os.environ.get("MYSQL_SETUP_PWD")
    if password is None:
        password = (
            getpass.getpass(f"MySQL {args.user} parolası: ") if sys.stdin.isatty() else os.environ.get("MYSQL_PWD", "")
        )
    if args.sample and args.no_seed:
        sys.exit("--sample seed hesaplarının üstüne kurulur; --no-seed ile birlikte kullanılamaz.")
    return setup(args.database, args.reset, not args.no_seed, args.user, password, sample=args.sample)


if __name__ == "__main__":
    sys.exit(main())
