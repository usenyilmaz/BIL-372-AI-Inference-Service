"""Uygulama katmanında şifreleme (AES-256-GCM): veritabanında düz metin durmaması gereken değerler için.

Kullanıldığı yerler:
  * sağlayıcı sunucusunun gizli anahtarı (provider_endpoint.endpoint_key_encrypted, #45);
  * isteğe bağlı sohbet kaydı (chat_session.title_encrypted, chat_message.content_encrypted, #53).

Anahtar veritabanında DEĞİL, ortamda durur: UKUS_DATA_KEY (32 baytın base64url hâli). Üretmek için:
    python -c "import secrets,base64; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
Tanımlı değilse SESSION_SECRET'tan türetilir (yerel kurulum hemen çalışsın diye) ve bir kez uyarı yazılır; bu durumda
SESSION_SECRET değişirse eski şifreli değerler çözülemez. Gerçek kurulumda UKUS_DATA_KEY ayrıca tanımlanmalıdır.

Her amaç (purpose) için ana anahtardan HKDF ile ayrı bir anahtar türetilir; bir alanın anahtarı başka bir alanı çözemez.
AAD (ek doğrulanmış veri) değeri satıra bağlar: ör. "provider:7" ile şifrelenen anahtar başka bir sağlayıcının satırına
kopyalanırsa çözülemez. Biçim: "v1:" + base64url(12 bayt nonce || şifreli metin || 16 bayt etiket).
"""

import base64
import logging
import os
from functools import lru_cache

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .config import env

log = logging.getLogger("ukus")
PREFIX = "v1:"


class SecretError(ValueError):
    """The value is not ours, was tampered with, or the data key changed."""


def _hkdf(material: bytes, info: bytes) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=b"ukus-secretbox", info=info).derive(material)


@lru_cache(maxsize=8)
def _master(data_key: str | None, session_secret: str | None) -> bytes:
    if data_key:
        try:
            raw = base64.urlsafe_b64decode(data_key + "=" * (-len(data_key) % 4))
        except ValueError as exc:
            raise RuntimeError("UKUS_DATA_KEY base64url olmalı (32 bayt).") from exc
        if len(raw) != 32:
            raise RuntimeError("UKUS_DATA_KEY 32 bayt olmalı.")
        return raw
    if not session_secret or len(session_secret) < 32:
        raise RuntimeError("UKUS_DATA_KEY (ya da en az 32 karakterlik SESSION_SECRET) gerekli.")
    log.warning("UKUS_DATA_KEY tanımlı değil; şifreleme anahtarı SESSION_SECRET'tan türetiliyor.")
    return _hkdf(session_secret.encode(), b"ukus-data-key-from-session-secret")


def _key(purpose: str) -> bytes:
    return _hkdf(_master(env("UKUS_DATA_KEY"), env("SESSION_SECRET")), purpose.encode())


def encrypt(plain: str, purpose: str, aad: str = "") -> str:
    nonce = os.urandom(12)
    sealed = AESGCM(_key(purpose)).encrypt(nonce, plain.encode("utf-8"), aad.encode())
    return PREFIX + base64.urlsafe_b64encode(nonce + sealed).decode().rstrip("=")


def decrypt(token: str, purpose: str, aad: str = "") -> str:
    if not token or not token.startswith(PREFIX):
        raise SecretError("şifreli değer değil")
    body = token[len(PREFIX) :]
    try:
        raw = base64.urlsafe_b64decode(body + "=" * (-len(body) % 4))
        return AESGCM(_key(purpose)).decrypt(raw[:12], raw[12:], aad.encode()).decode("utf-8")
    except (ValueError, InvalidTag) as exc:
        raise SecretError("şifreli değer çözülemedi (anahtar değişmiş ya da değer bozulmuş)") from exc


# Sağlayıcı sunucusu anahtarı (#45): her değer kendi sağlayıcısına bağlıdır.
ENDPOINT_PURPOSE = "provider-endpoint-key"


def seal_endpoint_key(provider_id: int, plain: str) -> str:
    return encrypt(plain, ENDPOINT_PURPOSE, f"provider:{int(provider_id)}")


def open_endpoint_key(provider_id: int, token: str | None) -> str | None:
    if not token:
        return None
    try:
        return decrypt(token, ENDPOINT_PURPOSE, f"provider:{int(provider_id)}")
    except SecretError:
        # Anahtar çözülemiyorsa sunucuya anahtarsız gidilir; sunucu reddederse istek yerel yedeğe düşer.
        log.error("provider %s: sunucu anahtarı çözülemedi (UKUS_DATA_KEY değişmiş olabilir)", provider_id)
        return None
