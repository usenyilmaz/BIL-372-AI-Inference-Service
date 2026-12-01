"""Cross-origin access for the static site (GitHub Pages) to a UKUŞ server, e.g. one running on the user's computer.

Only the origins in CORS_ORIGINS (comma separated, e.g. https://usenyilmaz.github.io) may call:
    /v1/*      OpenAI-compatible inference with an API key (Authorization: Bearer uk_...)
    /api/*     the site itself; the session travels in the X-UKUS-Session header, not in a cookie
No cookies cross origins (no Access-Control-Allow-Credentials): browsers block third-party cookies, so a site on
another origin signs in, receives its session token in the X-UKUS-Session response header and sends it back as a
request header (backend/identity/auth.py). Writes still need X-UKUS-Request: 1, which only a CORS-approved page can send.

GEÇİCİ: /api/* açılımı, kalıcı bir sunucu kurulana kadar GitHub Pages sitesinin bir tünel ya da geliştirici bilgisayarındaki
sunucuya bağlanabilmesi içindir. Kalıcı sunucuda site ve API aynı kökenden sunulursa bu açılım ve X-UKUS-Session
gerekmez; o zaman PATHS yeniden ("/v1/", "/api/health") olur. Takip: GitHub issue #48.

Chrome asks before a public page talks to a local address (Private / Local Network Access). Its preflight carries
Access-Control-Request-Private-Network; the answer must include Access-Control-Allow-Private-Network: true.
"""

from starlette.responses import Response

from .config import env

PATHS = ("/v1/", "/api/")
METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
HEADERS = "Authorization, Content-Type, Idempotency-Key, X-UKUS-Request, X-UKUS-Session, ngrok-skip-browser-warning"
EXPOSE = "X-UKUS-Session"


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
        response.headers["Access-Control-Expose-Headers"] = EXPOSE
        response.headers["Vary"] = "Origin"
        return response
