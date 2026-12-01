"""Cross-origin access for the static site (GitHub Pages) to a server running on the same computer.

Only the origins in CORS_ORIGINS (comma separated, e.g. https://usenyilmaz.github.io) and only these paths:
    /v1/*               OpenAI-compatible inference with an API key (Authorization: Bearer uk_...)
    /api/health         is the local server up, is the model up
    /api/auth/signup    the site opens a local organization account once and keeps its API key
No cookies cross origins (no Access-Control-Allow-Credentials): session-based /api/* routes stay same-origin only.

Chrome asks before a public page talks to a local address (Private / Local Network Access). Its preflight carries
Access-Control-Request-Private-Network; the answer must include Access-Control-Allow-Private-Network: true.
"""

from starlette.responses import Response

from .config import env

PATHS = ("/v1/", "/api/health", "/api/auth/signup")
METHODS = "GET, POST, OPTIONS"
HEADERS = "Authorization, Content-Type, Idempotency-Key, X-UKUS-Request"


def allowed_origins() -> set[str]:
    return {o.strip().rstrip("/") for o in (env("CORS_ORIGINS", "") or "").split(",") if o.strip()}


def shared(path: str) -> bool:
    return any(path == p or (p.endswith("/") and path.startswith(p)) for p in PATHS)


def install(app) -> None:
    """Register last so it wraps every other middleware (preflight answers before the session check)."""

    @app.middleware("http")
    async def cors(request, call_next):
        origin = request.headers.get("origin")
        if not origin or origin.rstrip("/") not in allowed_origins() or not shared(request.url.path):
            return await call_next(request)
        if request.method == "OPTIONS" and request.headers.get("access-control-request-method"):
            response = Response(status_code=204)
            response.headers["Access-Control-Allow-Methods"] = METHODS
            response.headers["Access-Control-Allow-Headers"] = HEADERS
            response.headers["Access-Control-Max-Age"] = "600"
            if request.headers.get("access-control-request-private-network") == "true":
                response.headers["Access-Control-Allow-Private-Network"] = "true"
        else:
            response = await call_next(request)
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
        return response
