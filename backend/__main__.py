"""python -m backend [--reload]  ->  uvicorn on HOST:PORT (default 127.0.0.1:3000)."""

import sys

import uvicorn

from .config import env, load_dotenv


def main() -> None:
    load_dotenv()
    uvicorn.run(
        "backend.app:create_app",
        factory=True,
        host=env("HOST", "127.0.0.1"),
        port=int(env("PORT", "3000")),
        reload="--reload" in sys.argv[1:],
        proxy_headers=False,
    )


if __name__ == "__main__":
    main()
