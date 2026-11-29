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
