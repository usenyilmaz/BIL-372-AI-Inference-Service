"""Yavuz'un elle yazacağı sorgular (docs/sprint-2-veritabani.md > "Elle yazılacak sorgular").

Her fonksiyonun gövdesi boştur ve `Yavuz with hand [Y-Hn]` bayrağıyla işaretlidir. Doldurulmamışken uç nokta
501 {"error": "hand_written_pending", "code": "Y-Hn"} döner; arayüz "Bu özellik henüz yazılmadı (Y-Hn)" gösterir.

Ortak kurallar:
- conn: backend.db havuzundan gelen PyMySQL bağlantısı (autocommit açık, satırlar dict). `with conn.cursor() as cur:`
- Değerler her zaman parametre (%s); f-string ya da string birleştirme yok.
- Müşteri / organizasyon kimliği çağırandan gelir (oturumdan alınmıştır); WHERE koşulunda mutlaka bulunur.
- Tutarlar Decimal döner; routes.py bunları metne çevirir.
- Veritabanı hataları yutulmaz; ortak eşleyici (backend/errors.py) HTTP koduna çevirir.
- Test: `python -m pytest -m hand -k Y_H<n>` (UKUS_TEST_MYSQL=1 ile, tests/api/test_billing_hand.py).
"""
from datetime import datetime
from decimal import Decimal


def top_spenders(conn, organization_id: int, period: str, min_spent: Decimal) -> list[dict]:
    # Yavuz with hand [Y-H1]
    # Amaç: Kurumsal hesapta seçili dönemde min_spent USD'den fazla harcayan üyeler.
    # Girdi: organization_id (oturumdan), period 'YYYY-MM', min_spent > 0
    # Çıktı: [{"userId", "fullName", "email", "requests", "spent"}], spent'e göre büyükten küçüğe
    # Tablolar: org_user, api_key (owner_user_id, B11), inference_request; sadece status='success'
    # Dönem sınırları: fn_billing_period_start(period) <= created_at < fn_billing_period_end(period)
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k Y_H1
    raise NotImplementedError("Yavuz with hand [Y-H1]")


def invoices(conn, customer_id: int) -> list[dict]:
    # Yavuz with hand [Y-H2]
    # Amaç: Kurumsal müşterinin kullanım faturaları (kind='usage'), en yeni dönem önce.
    # Girdi: customer_id (oturumdan)
    # Çıktı: [{"id", "period", "subtotal", "discountRate", "discountAmount", "total", "paid", "remaining", "status", "issuedAt"}]
    #        paid = sadece status='success' ödemelerin toplamı; remaining = total - paid; hiç ödemesi olmayan fatura da listelenir
    # Tablolar: invoice, payment
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k Y_H2
    raise NotImplementedError("Yavuz with hand [Y-H2]")


def invoice_detail(conn, customer_id: int, invoice_id: int) -> list[dict] | None:
    # Yavuz with hand [Y-H3]
    # Amaç: Faturanın model başına dökümü.
    # Girdi: customer_id (oturumdan), invoice_id (URL'den)
    # Çıktı: [{"modelId", "model", "requests", "inputTokens", "outputTokens", "cacheHitTokens", "amount"}], amount'a göre büyükten küçüğe;
    #        fatura bu müşterinin değilse ya da yoksa None (route 404 döner)
    # Tablolar: invoice, inference_request (invoice_id), model_price, ai_model
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k Y_H3
    raise NotImplementedError("Yavuz with hand [Y-H3]")


def balance_history(conn, customer_id: int) -> list[dict]:
    # Yavuz with hand [Y-H4]
    # Amaç: Bireysel bakiye hareketleri tek listede: yüklemeler (+) ve günlük harcamalar (−), en yeni önce.
    # Girdi: customer_id (oturumdan; bireysel müşteri)
    # Çıktı: [{"at", "kind": "topup" | "usage", "amount", "requests"}]
    #        topup: başarılı her yükleme ödemesi (amount > 0, requests = 0)
    #        usage: faturasız başarılı isteklerin gün (UTC) başına toplamı (amount < 0, requests = istek sayısı)
    # Tablolar: invoice (kind='topup'), payment (status='success'), inference_request, api_key, project
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k Y_H4
    raise NotImplementedError("Yavuz with hand [Y-H4]")


def project_spend(conn, customer_id: int, period: str) -> list[dict]:
    # Yavuz with hand [Y-H5]
    # Amaç: Kurumsal müşteride proje başına dönem harcaması ve toplam içindeki yüzdesi.
    # Girdi: customer_id (oturumdan), period 'YYYY-MM'
    # Çıktı: [{"projectId", "project", "requests", "spent", "share"}], share yüzde (0–100, 2 ondalık), spent'e göre büyükten küçüğe;
    #        o dönemde isteği olmayan projeler listelenmez
    # Tablolar: project, api_key, inference_request; sadece status='success'
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k Y_H5
    raise NotImplementedError("Yavuz with hand [Y-H5]")


def create_discount(conn, name: str, rate: Decimal, valid_from: datetime, valid_to: datetime | None) -> int:
    # Yavuz with hand [Y-H6]
    # Amaç: Platform yöneticisi indirim kataloğuna yeni indirim ekler. Yeni discount_id'yi döner.
    # Girdi: name (kırpılmış, 1–120), rate (0 < rate <= 100, 2 ondalık), valid_from (UTC), valid_to (UTC, isteğe bağlı)
    # Çıktı: discount_id (int)
    # Tablolar: discount
    # Hatalar: CHECK ihlali 3819 -> 400, ad tekrarı 1062 -> 409 (yutulmaz, yukarı fırlatılır)
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k Y_H6
    raise NotImplementedError("Yavuz with hand [Y-H6]")


def update_discount(conn, discount_id: int, name: str | None, valid_to: datetime | None) -> bool:
    # Yavuz with hand [Y-H7]
    # Amaç: İndirimi yeniden adlandırmak ya da erken bitirmek (yalnızca verilen alanlar değişir).
    # Girdi: discount_id (URL'den), name (isteğe bağlı), valid_to (isteğe bağlı, UTC)
    # Çıktı: indirim varsa True, yoksa False (route 404 döner)
    # Tablolar: discount
    # Hatalar: trg_discount_guard oranı/başlangıcı değiştirmeyi ve bitişi ileri almayı reddeder (45312 -> 409)
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k Y_H7
    raise NotImplementedError("Yavuz with hand [Y-H7]")
