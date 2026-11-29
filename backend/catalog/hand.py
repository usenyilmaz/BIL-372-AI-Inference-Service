"""Ural'ın elle yazacağı sorgular (docs/sprint-2-veritabani.md, "Elle yazılacak sorgular").

Her fonksiyonun gövdesini Ural yazar: SQL ve sonucun dönüştürülmesi. Yazılana kadar NotImplementedError fırlatır;
ortak hata işleyici bunu 501 {"error": "hand_written_pending", "code": "U-Hn"} olarak döner.
Testler: pytest -m hand -k U_H (tests/api/test_catalog_hand.py).

Kurallar: ham SQL, değerler her zaman parametre (%s); f-string ya da string birleştirme yok. Veritabanı hataları
yutulmaz (1062, 1452, 3819, 45xxx yukarı fırlatılır). Müşteri/sahiplik kimliği çağırandan (oturumdan) gelir.
`conn` PyMySQL bağlantısıdır: autocommit açık, satırlar dict olarak döner (DictCursor).
"""


def list_models(conn) -> list[dict]:
    # Ural with hand [U-H1]
    # Amaç: Model kataloğu: yayındaki (is_active) modeller, sağlayıcı adı, şu an geçerli fiyat dönemi ve varsa
    #       planlanmış bir sonraki fiyat dönemi.
    # Girdi: yok ("şu an" = UTC_TIMESTAMP(6); bağlantı UTC'dedir)
    # Çıktı: [{"id", "name", "providerId", "providerName",
    #          "inputPrice", "outputPrice", "cacheHitPrice", "priceValidFrom",
    #          "nextInputPrice", "nextOutputPrice", "nextCacheHitPrice", "nextValidFrom"}]
    #        Fiyatlar USD / 1M token (Decimal). Şu an geçerli fiyatı olmayan model listede yer almaz.
    #        Planlanmış dönem yoksa next* alanları None. Sağlayıcı adına, sonra model adına göre sıralı.
    # Tablolar: ai_model, provider, model_price (grup başına en yeni satır: valid_from <= şimdi)
    # İpucu: alt sorgu ya da ROW_NUMBER() OVER (PARTITION BY ...)
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k U_H1
    raise NotImplementedError("Ural with hand [U-H1]")


def insert_api_key(conn, project_id: int, owner_user_id: int | None, label: str, key_hash: str, key_hint: str) -> int:
    # Ural with hand [U-H5]
    # Amaç: Yeni API anahtarı kaydı. Düz anahtar DB'ye yazılmaz: çağıran onu Python'da üretir, SHA-256 özetini
    #       (key_hash, 64 onaltılık karakter) ve son karakterlerini (key_hint) verir; düz anahtar yalnızca
    #       cevapta bir kez döner.
    # Girdi: project_id (çağıran oturumdaki müşterinin projesi olduğunu denetlemiştir), owner_user_id (kurumsal
    #        üye; bireysel hesapta None), label, key_hash, key_hint
    # Çıktı: yeni key_id (int)
    # Tablolar: api_key (project_id, owner_user_id, label, key_hash, key_hint)
    # Hatalar: aynı key_hash → 1062; sahip projenin organizasyonundan değilse → 45114; olmayan proje → 1452.
    #          Hepsi yukarı fırlatılır.
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k U_H5
    raise NotImplementedError("Ural with hand [U-H5]")


def list_requests(conn, customer_id: int, member_user_id: int | None, project_id: int | None, model_id: int | None,
                  status: str | None, from_at, to_at, limit: int, offset: int) -> dict:
    # Ural with hand [U-H2]
    # Amaç: İstek kayıtları ekranı: müşterinin istekleri, isteğe bağlı filtrelerle, sayfa sayfa ve toplam sayıyla.
    # Girdi: customer_id (oturumdan; her zaman WHERE'de)
    #        member_user_id: None → müşterinin bütün projeleri (bireysel hesap, kurumsal yönetici);
    #                        bir değer → yalnızca bu üyenin takımlarının projeleri (org_user_team → team_project)
    #        project_id, model_id, status ('running' | 'success' | 'error' | 'cancelled'): None ise filtre yok
    #        from_at, to_at: datetime (UTC) ya da None; aralık [from_at, to_at) ve created_at'e uygulanır
    #        limit (20), offset (sayfa * 20; çağıran hesaplar)
    # Çıktı: {"total": filtreye uyan bütün isteklerin sayısı (sayfadan bağımsız),
    #         "items": [{"id", "projectId", "projectName", "keyId", "keyLabel", "modelId", "modelName", "providerName",
    #                    "servedModel", "status", "errorCode", "inputTokens", "outputTokens", "cacheHitTokens",
    #                    "cost", "createdAt", "finishedAt", "durationMs"}]}
    #        En yeni önce (created_at, sonra id büyükten küçüğe). durationMs: finished_at − started_at milisaniye,
    #        çalışan istekte None.
    # Tablolar: inference_request → api_key → project; model_price → ai_model → provider
    # İpucu: dinamik WHERE (yalnızca sabit SQL parçaları birleştirilir, değerler %s), LIMIT/OFFSET;
    #        toplam için ayrı COUNT(*)
    # Kural: parametreli sorgu (%s); kullanıcıdan gelen değer asla SQL metnine eklenmez
    # Test: pytest -m hand -k U_H2
    raise NotImplementedError("Ural with hand [U-H2]")


def provider_stats(conn, provider_id: int, period: str) -> list[dict]:
    # Ural with hand [U-H3]
    # Amaç: Sağlayıcı paneli istatistikleri: sağlayıcının kendi modelleri için seçilen dönemde istek sayısı,
    #       başarı oranı, token, cache hit ve gelir. Müşteri bilgisi (müşteri, proje, anahtar) dönmez.
    # Girdi: provider_id (oturumdan), period 'YYYY-MM' (Europe/Istanbul takvim ayı)
    # Çıktı: sağlayıcının bütün modelleri (yayından kaldırılmış olanlar da, hiç isteği olmayanlar da) için
    #        [{"modelId", "modelName", "isActive", "requests", "success", "errors", "cancelled", "running",
    #          "successRate", "inputTokens", "outputTokens", "cacheHitTokens", "revenue"}]
    #        requests: dönemdeki bütün istekler (her durum). successRate: success / (success + errors + cancelled),
    #        bitmiş istek yoksa None; 4 ondalık (Decimal). Token toplamları ve gelir (cost toplamı) yalnızca
    #        başarılı isteklerden. Model adına göre sıralı.
    # Tablolar: ai_model, model_price, inference_request; dönem: created_at, [fn_billing_period_start(period),
    #           fn_billing_period_end(period)) (51_rules_billing.sql)
    # İpucu: GROUP BY model; SUM(CASE WHEN ...); istek olmayan modeller için LEFT JOIN ve COALESCE
    #        Doğrudan tablolardan; v_usage_daily (60_views_usage.sql) kullanılmaz.
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k U_H3
    raise NotImplementedError("Ural with hand [U-H3]")


def insert_price(conn, provider_id: int, model_id: int, input_price, output_price, cache_hit_price, valid_from) -> int | None:
    # Ural with hand [U-H4]
    # Amaç: Sağlayıcının kendi modeli için yeni fiyat dönemi açmak. Eski dönemler değişmez; geçmiş istekler kendi
    #       price_id'leriyle ücretlenmeye devam eder.
    # Girdi: provider_id (oturumdan), model_id, üç fiyat (Decimal, USD / 1M token, >= 0),
    #        valid_from (datetime, UTC; geleceğe ait olduğunu çağıran denetlemiştir)
    # Çıktı: yeni price_id; model yoksa ya da bu sağlayıcının değilse None (çağıran 404 döner)
    # Tablolar: model_price, ai_model (sahiplik: ai_model.provider_id)
    # Hatalar: aynı (model_id, valid_from) → 1062; negatif fiyat → 3819. Yukarı fırlatılır.
    # İpucu: sahiplik WHERE/JOIN ile tek sorguda; eklenen satır sayısı sahipliği söyler
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k U_H4
    raise NotImplementedError("Ural with hand [U-H4]")


def set_model_active(conn, provider_id: int, model_id: int, active: bool) -> bool:
    # Ural with hand [U-H7]
    # Amaç: Sağlayıcının kendi modelini yayından kaldırmak / yeniden yayına almak (ai_model.is_active).
    #       Geçmiş istekler değişmez; yayında olmayan modelle yeni istek açılamaz (sp_inference_reserve, 45105).
    # Girdi: provider_id (oturumdan), model_id, active
    # Çıktı: True: model bu sağlayıcının (artık istenen durumda); False: yok ya da başka sağlayıcının (çağıran 404)
    # Tablolar: ai_model
    # Dikkat: PyMySQL'de cursor.rowcount *değişen* satır sayısıdır; model zaten istenen durumdaysa UPDATE 0 döner,
    #         ama bu durumda da sonuç True olmalı (aynı isteği iki kez göndermek 404 vermez).
    # Kural: parametreli sorgu (%s); f-string ya da string birleştirme yok
    # Test: pytest -m hand -k U_H7
    raise NotImplementedError("Ural with hand [U-H7]")


def update_mcp_connection(conn, customer_id: int, mcp_id: int, name: str | None, server_url: str | None,
                          is_enabled: bool | None) -> bool:
    # Ural with hand [U-H6]
    # Amaç: MCP bağlantısının adını, URL'sini ya da açık/kapalı durumunu değiştirmek; yalnızca oturumdaki müşterinin
    #       projesindeki bağlantı. None verilen alan değişmez (en az biri verilir).
    # Girdi: customer_id (oturumdan), mcp_id, name / server_url / is_enabled (None = değiştirme).
    #        URL biçimi ve rol/takım yetkisi çağıranda denetlenmiştir (URL denetimi Python'da).
    # Çıktı: True: bağlantı bu müşterinin (artık istenen değerlerde); False: yok ya da başka müşterinin (çağıran 404)
    # Tablolar: mcp_connection ↔ project (müşteri project.customer_id'dedir)
    # Hatalar: aynı projede aynı ad → 1062 (yukarı fırlatılır)
    # İpucu: JOIN'li UPDATE; değişmeyecek alanlar için COALESCE ya da yalnızca sabit SET parçaları
    # Dikkat: PyMySQL'de cursor.rowcount *değişen* satır sayısıdır; değerler zaten aynıysa 0 döner, ama sonuç True olmalı.
    # Kural: parametreli sorgu (%s); kullanıcıdan gelen değer asla SQL metnine eklenmez
    # Test: pytest -m hand -k U_H6
    raise NotImplementedError("Ural with hand [U-H6]")
