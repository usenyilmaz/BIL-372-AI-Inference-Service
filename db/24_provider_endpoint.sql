-- 24_provider_endpoint.sql — sahibi: Ural Şenyılmaz.
-- Sağlayıcının kendi model sunucusu (OpenAI uyumlu, ör. https://api.ornek.com/v1). Sunucu tanımlamış sağlayıcının
-- modellerine gelen istekler önce bu sunucuya gider; satır yoksa ya da sunucu yoklamaya cevap vermiyorsa istek
-- platformun yerel llama.cpp sunucusuna (yedek) gider. Hangisinin yanıt verdiği inference_request.served_by'a yazılır.
--
-- Ayrı 1:1 tablo (Elmasri-Navathe, Bölüm 9, Adım 3, FK yaklaşımı): sunucusu olmayan sağlayıcı satırı yoktur, bu yüzden
-- provider tablosunda çoğu satırda NULL kalacak iki sütun bulunmaz (Bölüm 14, "NULL'ları azaltın" kuralı).
-- FK, katılımı tam olan taraftadır (her sunucunun bir sağlayıcısı vardır); PK aynı zamanda FK'dır, en çok bir sunucu.
--
-- endpoint_key, sağlayıcı sunucusunun istediği gizli anahtardır; API'de hiçbir zaman geri döndürülmez (yalnızca
-- "anahtar tanımlı mı" bilgisi döner).
-- BİLİNEN EKSİK — endpoint_key şifrelenmeden (düz metin) saklanır. Gerekçe: proje beta ve yerel kurulumda çalışıyor;
-- veritabanına yalnızca uygulama ve yönetici erişiyor, anahtar API'den hiç dönmüyor ve kullanıcı parolaları gibi
-- tek yönlü özetlenemez (sunucuya her istekte aynen gönderilmesi gerekir). Şifreleme, bir anahtar yönetimi (gizli
-- anahtarın nerede durduğu, döndürülmesi) kararı ister; bu sprintin kapsamı dışında bırakıldı.
-- Gerçek kullanımdan önce: uygulama katmanında AES-GCM ile şifrelemek (anahtar .env'de ENDPOINT_KEY_SECRET gibi
-- ayrı bir değişkende, veritabanında değil) ya da anahtarı bir gizli bilgi yöneticisinde tutmak. Takip: #45.

CREATE TABLE provider_endpoint (
  provider_id  BIGINT UNSIGNED NOT NULL,
  endpoint_url VARCHAR(2048) NOT NULL,
  endpoint_key VARCHAR(512) NULL,
  updated_at   DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  CONSTRAINT pk_provider_endpoint PRIMARY KEY (provider_id),
  CONSTRAINT fk_provider_endpoint_provider FOREIGN KEY (provider_id)
    REFERENCES provider (provider_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_provider_endpoint_url CHECK (endpoint_url REGEXP '^https?://[^/@?#[:space:]]+(/[^[:space:]]*)?$'),
  CONSTRAINT chk_provider_endpoint_key CHECK (endpoint_key IS NULL OR CHAR_LENGTH(endpoint_key) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
