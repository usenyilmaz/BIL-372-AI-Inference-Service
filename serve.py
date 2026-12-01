"""Local static preview. No database, API calls, or third-party dependencies."""

import argparse
import functools
import http.server
from pathlib import Path

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="UKUS AI local UI preview")
    parser.add_argument("--port", type=int, default=3000)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    print(f"UKUS AI: http://127.0.0.1:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
