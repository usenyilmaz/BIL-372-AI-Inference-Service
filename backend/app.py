"""FastAPI application: serves the interface (index.html, src/, assets/) and every /api/* route in one process.

Run:  python -m backend            (http://127.0.0.1:3000, see backend/__main__.py)

Each domain module exposes install(app) and is listed in DOMAINS. A domain that is not merged yet is skipped,
so the app runs with whatever is on the branch. Add your module's line here in a small PR.
"""

import asyncio
import importlib
import logging
import mimetypes
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import cors, errors, health
from .config import ROOT, load_dotenv
from .db import Pool

log = logging.getLogger("ukus")

# Same types on every OS (Windows takes them from the registry otherwise).
for _type, _ext in (
    ("text/javascript", ".js"),
    ("text/css", ".css"),
    ("image/svg+xml", ".svg"),
    ("font/woff2", ".woff2"),
):
    mimetypes.add_type(_type, _ext)

DOMAINS = [
    "backend.identity.auth",  # Anıl: giriş, oturum, hesap, organizasyon (oturum ara katmanını da kurar)
    "backend.identity.applications",  # Anıl: sağlayıcı başvuruları ve onayı
    "backend.billing.routes",  # Yavuz: bakiye, abonelik, indirim, fatura, ödeme
    "backend.catalog.routes",  # Ural: model kataloğu (U3/U5), anahtarlar, istek kayıtları, sağlayıcı, MCP
    "backend.inference.routes",  # Ural: çalışma alanından inference akışı (U3)
    "backend.catalog.provider",  # Ural: sağlayıcı paneli (U6)
    "backend.inference.openai",  # Ural: OpenAI uyumlu /v1/chat/completions (U7)
    "backend.chat",
    "backend.catalog.mcp",  # Ural: MCP bağlantıları (U8)
]


def install_domains(app: FastAPI) -> list[str]:
    installed = []
    for name in DOMAINS:
        try:
            module = importlib.import_module(name)
        except ModuleNotFoundError as exc:
            if exc.name and name.startswith(exc.name):  # the domain itself is absent, not one of its imports
                log.info("domain %s not present; skipped", name)
                continue
            raise
        module.install(app)
        installed.append(name)
    return installed


def create_app() -> FastAPI:
    load_dotenv()
    pool = Pool()

    @asynccontextmanager
    async def lifespan(_app):
        # Domains may register long-running coroutines (e.g. the inference reaper) in app.state.background.
        tasks = [asyncio.create_task(start()) for start in getattr(_app.state, "background", [])]
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            pool.close()

    app = FastAPI(title="UKUŞ API", version="0.2.0-beta", docs_url="/docs", redoc_url=None, lifespan=lifespan)
    app.state.pool = pool
    # Anıl's identity module opens its connections through this hook (backend/identity/auth.py).
    app.state.identity_connection = app.state.pool.connection
    app.include_router(health.router)
    app.state.domains = install_domains(app)
    errors.install(app)

    # The interface files must be revalidated on every load: a browser that mixes a cached old module with a new one
    # breaks (e.g. "U.servedTag is not a function" after an update). no-cache still lets it reuse unchanged files (304).
    @app.middleware("http")
    async def revalidate_interface(request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path in ("/", "/styles.css") or path.startswith("/src/"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    cors.install(app)  # last: wraps everything; see backend/cors.py

    for directory in ("src", "assets"):
        app.mount("/" + directory, StaticFiles(directory=ROOT / directory), name=directory)

    @app.get("/", include_in_schema=False)
    def index():
        return FileResponse(ROOT / "index.html")

    @app.get("/styles.css", include_in_schema=False)
    def styles():
        return FileResponse(ROOT / "styles.css")

    return app
