"""Bütün testler tek komutla, tek özetle:

    python -m tools.test_all            # arayüz + sözdizimi + pytest; MySQL ayarlıysa SQL testleri de
    python -m tools.test_all --no-db    # MySQL gerektirenleri atla

MySQL testleri MYSQL_PWD (ya da MYSQL_SETUP_PWD) tanımlıyken çalışır; her çalıştırıcı kendi atılabilir
veritabanını kurar ve 'ukus'a dokunmaz. Bağlantı: MYSQL_HOST, MYSQL_PORT, MYSQL_USER (varsayılan root), MYSQL_BIN.
"""

import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def node() -> str:
    return shutil.which("node") or sys.exit("Node.js bulunamadı (README > Kurulum).")


def main(argv=None) -> int:
    # Windows'ta çıktı bir dosyaya ya da boruya yönlendirilince konsol kodlaması cp1252 olur ve özet satırındaki
    # Türkçe harfler (ı, ş) UnicodeEncodeError verir.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    sys.path.insert(0, str(ROOT))
    from backend.config import load_dotenv

    load_dotenv()
    parser = argparse.ArgumentParser(description="UKUŞ testleri")
    parser.add_argument("--no-db", action="store_true", help="MySQL gerektiren testleri atla")
    args = parser.parse_args(argv)

    # SQL çalıştırıcıları ve pytest MySQL testleri yönetici hesabıyla atılabilir şema kurar.
    db_env = dict(os.environ)
    if "MYSQL_SETUP_PWD" in os.environ:
        db_env["MYSQL_PWD"] = os.environ["MYSQL_SETUP_PWD"]
    db_env["MYSQL_USER"] = os.environ.get("MYSQL_SETUP_USER", "root")
    if not db_env.get("MYSQL_BIN"):
        from tools.db_setup import mysql_binary

        db_env["MYSQL_BIN"] = mysql_binary() if not args.no_db else ""
    db = not args.no_db and ("MYSQL_PWD" in os.environ or "MYSQL_SETUP_PWD" in os.environ)

    steps = [
        ("Arayüz testleri (node --test)", [node(), "--test"], os.environ, False),
        ("Sözdizimi (tools/check.mjs)", [node(), "tools/check.mjs"], os.environ, False),
        (
            "Backend (pytest)",
            [sys.executable, "-m", "pytest", "-q"],
            {**db_env, "UKUS_TEST_MYSQL": "1" if db else "0"},
            False,
        ),
    ]
    for runner in ("run_yavuz.mjs", "run_ural.mjs", "run_anil.mjs"):
        if (ROOT / "db" / "tests" / runner).is_file():
            steps.append((f"SQL: db/tests/{runner}", [node(), f"db/tests/{runner}"], db_env, True))

    results = []
    for title, cmd, env, needs_db in steps:
        if needs_db and not db:
            results.append((title, "atlandı", 0.0))
            continue
        print(f"\n=== {title}", flush=True)
        start = time.monotonic()
        code = subprocess.run(cmd, cwd=ROOT, env=env).returncode
        results.append((title, "geçti" if code == 0 else f"KALDI (çıkış {code})", time.monotonic() - start))

    print("\n=== Özet")
    for title, outcome, seconds in results:
        print(f"  {outcome:<16} {title}" + (f"  ({seconds:.0f} sn)" if seconds else ""))
    if not db and not args.no_db:
        print("  Not: MySQL testleri için MYSQL_PWD ya da MYSQL_SETUP_PWD tanımla.")
    return 0 if all(outcome in ("geçti", "atlandı") for _, outcome, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
