-- Sağlayıcının kendi model sunucusu (OpenAI uyumlu, ör. https://api.ornek.com/v1) — sahibi: Ural Şenyılmaz.
-- endpoint_url doluysa o sağlayıcının modellerine gelen istekler önce bu sunucuya gider; sunucu tanımlı değilse ya da
-- yoklamaya cevap vermiyorsa istek platformun yerel llama.cpp sunucusuna (yedek) gider. Hangisinin yanıt verdiği
-- inference_request.served_model'e yazılır. endpoint_key, sağlayıcı sunucusunun istediği gizli anahtardır; API'de
-- hiçbir zaman geri döndürülmez (yalnızca "anahtar tanımlı mı" bilgisi döner).
--
-- BİLİNEN EKSİK — endpoint_key şifrelenmeden (düz metin) saklanır. Gerekçe: proje beta ve yerel kurulumda çalışıyor;
-- veritabanına yalnızca uygulama ve yönetici erişiyor, anahtar API'den hiç dönmüyor ve kullanıcı parolaları gibi
-- tek yönlü özetlenemez (sunucuya her istekte aynen gönderilmesi gerekir). Şifreleme, bir anahtar yönetimi (gizli
-- anahtarın nerede durduğu, döndürülmesi) kararı ister; bu sprintin kapsamı dışında bırakıldı.
-- Gerçek kullanımdan önce: uygulama katmanında AES-GCM ile şifrelemek (anahtar .env'de ENDPOINT_KEY_SECRET gibi
-- ayrı bir değişkende, veritabanında değil) ya da anahtarı bir gizli bilgi yöneticisinde tutmak.
-- Yeni ya da mevcut şemada çalışır (sütun varsa dokunmaz).
DELIMITER $$
DROP PROCEDURE IF EXISTS sp_install_provider_endpoint$$
CREATE PROCEDURE sp_install_provider_endpoint()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
                 AND table_name = 'provider' AND column_name = 'endpoint_url') THEN
    ALTER TABLE provider
      ADD endpoint_url VARCHAR(2048) NULL,
      ADD endpoint_key VARCHAR(512) NULL,
      ADD CONSTRAINT chk_provider_endpoint_url CHECK (endpoint_url IS NULL OR endpoint_url REGEXP '^https?://[^/@?#[:space:]]+(/[^[:space:]]*)?$'),
      ADD CONSTRAINT chk_provider_endpoint_key CHECK (endpoint_key IS NULL OR endpoint_url IS NOT NULL);
  END IF;
END$$
CALL sp_install_provider_endpoint()$$
DROP PROCEDURE sp_install_provider_endpoint$$
DELIMITER ;
