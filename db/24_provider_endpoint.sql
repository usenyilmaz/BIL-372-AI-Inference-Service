-- 24_provider_endpoint.sql — sahibi: Ural Şenyılmaz.
-- Sağlayıcının kendi model sunucusu (OpenAI uyumlu, ör. https://api.ornek.com/v1). Sunucu tanımlamış sağlayıcının
-- modellerine gelen istekler önce bu sunucuya gider; satır yoksa ya da sunucu yoklamaya cevap vermiyorsa istek
-- platformun yerel llama.cpp sunucusuna (yedek) gider. Hangisinin yanıt verdiği inference_request.served_by'a yazılır.
--
-- Ayrı 1:1 tablo (Elmasri-Navathe, Bölüm 9, Adım 3, FK yaklaşımı): sunucusu olmayan sağlayıcı satırı yoktur, bu yüzden
-- provider tablosunda çoğu satırda NULL kalacak iki sütun bulunmaz (Bölüm 14, "NULL'ları azaltın" kuralı).
-- FK, katılımı tam olan taraftadır (her sunucunun bir sağlayıcısı vardır); PK aynı zamanda FK'dır, en çok bir sunucu.
--
-- endpoint_key_encrypted, sağlayıcı sunucusunun istediği gizli anahtardır; API'de hiçbir zaman geri döndürülmez (yalnızca
-- "anahtar tanımlı mı" bilgisi döner). Uygulama katmanında AES-256-GCM ile şifrelenmiş olarak saklanır
-- (backend/secretbox.py, #45): anahtar veritabanında değil ortamda (UKUS_DATA_KEY) durur ve her değer kendi
-- sağlayıcısına bağlıdır (AAD "provider:<id>"), başka bir satıra kopyalanırsa çözülemez. Parola gibi tek yönlü
-- özetlenemez, çünkü her istekte sağlayıcı sunucusuna aynen gönderilmesi gerekir; bu yüzden şifreleme seçildi.
-- CHECK düz metin yazılmasını engeller: değer "v1:" önekli şifreli biçimde olmalıdır.
CREATE TABLE provider_endpoint (
  provider_id  BIGINT UNSIGNED NOT NULL,
  endpoint_url VARCHAR(2048) NOT NULL,
  endpoint_key_encrypted VARCHAR(1024) CHARACTER SET ascii COLLATE ascii_bin NULL,
  updated_at   DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  CONSTRAINT pk_provider_endpoint PRIMARY KEY (provider_id),
  CONSTRAINT fk_provider_endpoint_provider FOREIGN KEY (provider_id)
    REFERENCES provider (provider_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_provider_endpoint_url CHECK (endpoint_url REGEXP '^https?://[^/@?#[:space:]]+(/[^[:space:]]*)?$'),
  CONSTRAINT chk_provider_endpoint_key CHECK (endpoint_key_encrypted IS NULL OR endpoint_key_encrypted LIKE 'v1:%')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
