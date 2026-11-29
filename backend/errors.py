"""One error body for every /api/* failure: {"error": slug, "code": number, "message": Turkish text}.

MySQL errors are mapped by MYSQL_ERRNO. Business-rule codes live at the top of each rules file:
451xx 50_business_rules.sql (Ural), 452xx 10_identity.sql and account files (Anıl), 453xx 51_rules_billing.sql (Yavuz).
"""
import logging

import pymysql
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .db import errno

log = logging.getLogger("ukus")

# errno -> (HTTP status, slug, message)
MYSQL_ERRORS: dict[int, tuple[int, str, str]] = {
    # MySQL
    1062: (409, "duplicate", "Bu kayıt zaten var."),
    1142: (403, "forbidden", "Veritabanı hesabının bu işleme izni yok."),
    1205: (503, "busy", "Kayıt meşgul, tekrar deneyin."),
    1213: (409, "deadlock", "Eşzamanlı işlem çakıştı, tekrar deneyin."),
    1452: (404, "reference_not_found", "Bağlı kayıt bulunamadı."),
    3819: (400, "invalid_value", "Geçersiz değer."),
    # Ural: kapasite, fiyat, erişim (451xx)
    45101: (503, "capacity_full", "Sağlayıcının kapasitesi dolu, biraz sonra tekrar deneyin."),
    45102: (403, "key_revoked", "API anahtarı iptal edilmiş."),
    45103: (404, "key_not_found", "API anahtarı bulunamadı."),
    45104: (404, "model_not_found", "Model bulunamadı."),
    45105: (409, "model_inactive", "Model yayında değil."),
    45106: (409, "no_price", "Model için geçerli fiyat yok."),
    45107: (409, "idempotency_conflict", "Aynı istek anahtarı farklı içerikle kullanıldı."),
    45108: (400, "invalid_argument", "Geçersiz değer."),
    45109: (404, "request_not_found", "İstek bulunamadı."),
    45110: (409, "limit_below_active", "Limit, çalışan istek sayısından düşük olamaz."),
    45111: (404, "provider_not_found", "Sağlayıcı bulunamadı."),
    45112: (409, "immutable_record", "Bu kayıt değiştirilemez."),
    45113: (402, "insufficient_credit", "Yetersiz bakiye. Devam etmek için bakiye yükleyin."),
    45114: (400, "key_owner_mismatch", "Anahtarın sahibi bu projenin organizasyonunda üye değil."),
    # Anıl: kimlik ve hesap (452xx)
    45201: (400, "invalid_argument", "Geçersiz değer."),
    45202: (409, "seed_conflict", "Örnek veri yalnızca boş şemaya yüklenebilir."),
    45203: (409, "immutable_record", "Projenin müşterisi değiştirilemez."),
    45204: (409, "email_in_use", "E-posta kullanımda."),
    45205: (503, "busy", "Tekrar deneyin."),
    45206: (404, "not_found", "Kayıt bulunamadı."),
    45207: (409, "last_admin", "Organizasyonun son yöneticisi kaldırılamaz."),
    # Yavuz: abonelik, indirim, fatura, ödeme, bakiye (453xx)
    45301: (400, "invalid_argument", "Geçersiz değer."),
    45302: (404, "customer_not_found", "Müşteri bulunamadı."),
    45303: (409, "subscription_not_active", "Abonelik etkin değil."),
    45304: (404, "discount_not_found", "İndirim bulunamadı."),
    45305: (409, "discount_expired", "İndirimin süresi dolmuş."),
    45306: (409, "discount_limit", "İndirimlerin toplamı %100'ü geçemez."),
    45307: (409, "period_not_closed", "Dönem henüz kapanmadı."),
    45308: (404, "invoice_not_found", "Fatura bulunamadı."),
    45309: (409, "requests_still_running", "Dönemde hâlâ çalışan istekler var."),
    45310: (409, "overpayment", "Fazla ödeme reddedildi."),
    45311: (409, "payment_reference_conflict", "Bu ödeme referansı başka bir işlemde kullanıldı."),
    45312: (409, "immutable_record", "Bu kayıt değiştirilemez."),
    45313: (409, "invoice_mismatch", "İstek bu faturaya ait değil."),
    45314: (409, "already_invoiced", "İstek zaten faturalanmış."),
    45315: (409, "not_prepaid", "Kurumsal hesaplar bakiye yüklemez; aylık fatura alır."),
}

STATUS_SLUGS = {400: "bad_request", 401: "unauthorized", 402: "payment_required", 403: "forbidden", 404: "not_found",
                405: "method_not_allowed", 409: "conflict", 422: "validation_error", 429: "too_many_requests",
                501: "not_implemented", 503: "unavailable"}


def body(status: int, error: str, code, message: str) -> JSONResponse:
    return JSONResponse({"error": error, "code": code, "message": message}, status_code=status)


def mysql_response(exc: pymysql.MySQLError) -> JSONResponse:
    code = errno(exc)
    if code in MYSQL_ERRORS:
        status, slug, message = MYSQL_ERRORS[code]
        return body(status, slug, code, message)
    if code in (2003, 2006, 2013):
        return body(503, "database_unavailable", code, "Veritabanına ulaşılamıyor.")
    log.exception("unmapped MySQL error %s", code, exc_info=exc)
    return body(500, "database_error", code, "Veritabanı işlemi tamamlanamadı.")


def install(app) -> None:
    """Register last, after every domain's install(): later handlers win, so every domain answers in this format."""

    @app.exception_handler(pymysql.MySQLError)
    async def mysql_error(request, exc):
        return mysql_response(exc)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request, exc):
        message = exc.detail if isinstance(exc.detail, str) else "İstek tamamlanamadı."
        return body(exc.status_code, STATUS_SLUGS.get(exc.status_code, "request_error"), exc.status_code, message)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        return body(422, "validation_error", 422, "Formdaki bilgileri kontrol edin.")

    @app.exception_handler(NotImplementedError)
    async def pending(request, exc):
        # Elle yazılacak fonksiyonlar `raise NotImplementedError("<isim> with hand [X-Hn]")` ile işaretlidir.
        text = str(exc)
        code = text.split("[")[-1].rstrip("]") if "[" in text else "pending"
        return body(501, "hand_written_pending", code, f"Bu özellik henüz yazılmadı ({code}).")
