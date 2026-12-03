"""Yerel kurulum denetimi: .env, MySQL girişi ve 'ukus' veritabanı. run-local.ps1 bunu çağırır; tek başına da çalışır.

    python -m tools.dev_setup            # eksikleri tamamlar, var olanı değiştirmez
    python -m tools.dev_setup --reset    # 'ukus' veritabanını silip yeniden kurar (örnek verilerle)

Çıkış kodları: 0 hazır · 2 MySQL parolası yanlış · 3 MySQL'e bağlanılamıyor · 4 parola girilmedi · 1 diğer.
"""

import argparse
import base64
import getpass
import re
import secrets
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENV = ROOT / ".env"
EXAMPLE = ROOT / ".env.example"
PAGES_ORIGIN = "https://usenyilmaz.github.io"
RESET_HELP = "README.md > 'MySQL root parolasını sıfırlama'"

# Yerel çalıştırmada .env.example'dan farklı olan değerler (yalnızca .env ilk kez oluşturulurken yazılır).
LOCAL_DEFAULTS = {"MYSQL_USER": "root", "MYSQL_SETUP_USER": "root", "CORS_ORIGINS": PAGES_ORIGIN}


def read_env(path: Path = ENV) -> dict:
    values = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            m = re.match(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$", line)
            if m:
                values[m.group(1)] = m.group(2).strip().strip('"').strip("'")
    return values


def set_env(key: str, value: str, path: Path = ENV) -> None:
    """KEY=value satırını yazar: varsa değiştirir, yoksa sona ekler. Diğer satırlara ve yorumlara dokunmaz."""
    lines = path.read_text(encoding="utf-8-sig").splitlines() if path.is_file() else []
    for i, line in enumerate(lines):
        if re.match(rf"^\s*{re.escape(key)}\s*=", line):
            lines[i] = f"{key}={value}"
            break
    else:
        lines.append(f"{key}={value}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def ensure_env(path: Path = ENV, example: Path = EXAMPLE) -> bool:
    """.env yoksa .env.example'dan oluşturur; oturum ve şifreleme anahtarları her durumda dolu olur. True: yeni oluşturuldu."""
    created = not path.is_file()
    if created:
        shutil.copyfile(example, path)
        for key, value in LOCAL_DEFAULTS.items():
            set_env(key, value, path)
    if len(read_env(path).get("SESSION_SECRET", "")) < 32:
        set_env("SESSION_SECRET", secrets.token_urlsafe(48), path)
    if not read_env(path).get("UKUS_DATA_KEY"):
        # Şifreli saklanan değerlerin anahtarı (backend/secretbox.py). Bir kez üretilir; değişirse eski değerler çözülemez.
        set_env("UKUS_DATA_KEY", base64.urlsafe_b64encode(secrets.token_bytes(32)).decode(), path)
    return created


def ensure_password(path: Path = ENV, ask=getpass.getpass, interactive: bool | None = None) -> bool:
    """MySQL parolası boşsa (bir kez) sorar ve .env'e yazar. False: girilmedi."""
    values = read_env(path)
    if values.get("MYSQL_PWD") or values.get("MYSQL_SETUP_PWD"):
        if not values.get("MYSQL_SETUP_PWD"):
            set_env("MYSQL_SETUP_PWD", values["MYSQL_PWD"], path)
        if not values.get("MYSQL_PWD"):
            set_env("MYSQL_PWD", values["MYSQL_SETUP_PWD"], path)
        return True
    if interactive is None:
        interactive = sys.stdin.isatty()
    if not interactive:
        return False
    password = ask("MySQL root parolası (.env'e yazılır, git'e girmez): ")
    if not password:
        return False
    set_env("MYSQL_PWD", password, path)
    set_env("MYSQL_SETUP_PWD", password, path)
    return True


def check_mysql(values: dict) -> tuple[int, str]:
    """(kod, mesaj): 0 bağlanıldı · 2 parola yanlış · 3 sunucu yok."""
    import pymysql

    try:
        conn = pymysql.connect(
            host=values.get("MYSQL_HOST") or "127.0.0.1",
            port=int(values.get("MYSQL_PORT") or 3306),
            user=values.get("MYSQL_SETUP_USER") or "root",
            password=values.get("MYSQL_SETUP_PWD") or values.get("MYSQL_PWD") or "",
            connect_timeout=5,
        )
    except pymysql.err.OperationalError as exc:
        code = exc.args[0] if exc.args else 0
        if code == 1045:
            return (
                2,
                f"MySQL root parolası kabul edilmedi. .env'deki MYSQL_PWD / MYSQL_SETUP_PWD'yi düzelt ya da parolayı sıfırla ({RESET_HELP}).",
            )
        return 3, "MySQL'e bağlanılamıyor. Servis çalışıyor mu? Yönetici PowerShell: Start-Service MySQL80"
    conn.close()
    return 0, "MySQL bağlantısı tamam."


def _scalar(values: dict, sql: str, args: tuple):
    import pymysql

    conn = pymysql.connect(
        host=values.get("MYSQL_HOST") or "127.0.0.1",
        port=int(values.get("MYSQL_PORT") or 3306),
        user=values.get("MYSQL_SETUP_USER") or "root",
        password=values.get("MYSQL_SETUP_PWD") or values.get("MYSQL_PWD") or "",
    )
    try:
        with conn.cursor() as cur:
            cur.execute(sql, args)
            return cur.fetchone()[0]
    finally:
        conn.close()


def database_exists(values: dict, name: str) -> bool:
    return _scalar(values, "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = %s", (name,)) == 1


def schema_is_current(values: dict, name: str) -> bool:
    """Eski şemaları ve eksik kurulumları yeni ilişki tablolarından ayırır."""
    return (
        _scalar(
            values,
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = %s"
            " AND table_type = 'BASE TABLE'"
            " AND table_name IN ('account', 'account_credential', 'api_key_owner', 'chat_session', 'chat_message')",
            (name,),
        )
        == 5
    )


SAMPLE_ADMIN = "admin@ukus.local"
SAMPLE_PASSWORD = "ukus-sample-2026"  # db/sample/sample_data.sql'deki hesaplarla aynı parola


def ensure_sample_admin(path: Path = ENV) -> None:
    """Örnek veriyle kurulumda .env'de platform yöneticisi yoksa örnek hesapla aynı parolalı bir tane yazar."""
    from argon2 import PasswordHasher

    set_env("ADMIN_EMAIL", SAMPLE_ADMIN, path)
    set_env("ADMIN_PASSWORD_HASH", PasswordHasher().hash(SAMPLE_PASSWORD), path)
    print(f"Platform yöneticisi .env'ye yazıldı: {SAMPLE_ADMIN} / {SAMPLE_PASSWORD}")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="UKUŞ yerel kurulum denetimi")
    parser.add_argument("--reset", action="store_true", help="veritabanını silip yeniden kur")
    parser.add_argument("--sample", action="store_true", help="veritabanını örnek veriyle yeniden kur (--reset içerir)")
    args = parser.parse_args(argv)

    if ensure_env():
        print(".env oluşturuldu (git'e girmez).")
    if not ensure_password():
        print("HATA: MySQL parolası yok. .env'deki MYSQL_PWD ve MYSQL_SETUP_PWD satırlarına root parolanı yaz.")
        return 4
    values = read_env()
    code, message = check_mysql(values)
    print(("" if code == 0 else "HATA: ") + message)
    if code:
        return code

    database = values.get("MYSQL_DATABASE") or "ukus"
    if args.reset or args.sample or not database_exists(values, database):
        print(f"'{database}' veritabanı kuruluyor…")
        import os

        sys.path.insert(0, str(ROOT))
        from tools import db_setup

        for key in ("MYSQL_HOST", "MYSQL_PORT", "MYSQL_BIN"):
            if values.get(key):
                os.environ.setdefault(key, values[key])
        result = db_setup.setup(
            database,
            True,
            True,
            values.get("MYSQL_SETUP_USER") or "root",
            values.get("MYSQL_SETUP_PWD") or values.get("MYSQL_PWD") or "",
            sample=args.sample,
        )
        if result:
            print("HATA: veritabanı kurulumu tamamlanamadı (yukarıdaki çıktıya bak).")
            return 1
        if args.sample and not values.get("ADMIN_EMAIL"):
            ensure_sample_admin()
    elif not schema_is_current(values, database):
        print(
            f"HATA: '{database}' eski veya eksik şemayla kurulmuş. Uygulama bu şemayla çalışmaz.\n"
            "      Yeniden kurmak için: .\\run-local.cmd -Sample   (örnek veriyle)  ya da  .\\run-local.cmd -Reset\n"
            "      Bu, yerel veritabanındaki verileri siler."
        )
        return 5
    else:
        print(f"'{database}' veritabanı hazır.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
