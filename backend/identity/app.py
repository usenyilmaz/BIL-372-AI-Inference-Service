"""Run: uvicorn backend.identity.app:create_app --factory (after SQL setup)."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .auth import install

ROOT = Path(__file__).resolve().parents[2]


def create_app():
    app = FastAPI(title="UKUŞ hesap API")
    install(app)
    for directory in ("assets", "src"):
        app.mount("/" + directory, StaticFiles(directory=ROOT / directory), name=directory)

    @app.get("/", include_in_schema=False)
    def home():
        return FileResponse(ROOT / "index.html")

    @app.get("/styles.css", include_in_schema=False)
    def styles():
        return FileResponse(ROOT / "styles.css")

    return app
