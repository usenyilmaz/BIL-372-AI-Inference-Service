"""API key material. The plain key is shown once; the database keeps only its SHA-256 digest and a short hint."""

import hashlib
import secrets


def generate() -> tuple[str, str, str]:
    """Return (plain key, key_hash, key_hint) in the same format as signup (backend/identity/auth.py)."""
    plain = "uk_" + secrets.token_urlsafe(32)
    return plain, digest(plain), plain[-4:]


def digest(plain: str) -> str:
    return hashlib.sha256(plain.encode()).hexdigest()
