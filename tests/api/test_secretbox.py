"""Uygulama katmanında şifreleme (backend/secretbox.py, #45 ve #53). Veritabanı gerekmez."""

import base64
import secrets

import pytest

from backend import secretbox


@pytest.fixture(autouse=True)
def data_key(monkeypatch):
    monkeypatch.setenv("UKUS_DATA_KEY", base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())
    monkeypatch.setenv("SESSION_SECRET", "s" * 48)


def test_roundtrip_and_format():
    token = secretbox.encrypt("gizli değer", "test", "satır:1")
    assert token.startswith("v1:") and "gizli" not in token
    assert secretbox.decrypt(token, "test", "satır:1") == "gizli değer"
    assert secretbox.encrypt("aynı", "test") != secretbox.encrypt("aynı", "test")  # her seferinde yeni nonce


def test_value_is_bound_to_its_row_and_purpose():
    token = secretbox.encrypt("x", "test", "provider:1")
    with pytest.raises(secretbox.SecretError):
        secretbox.decrypt(token, "test", "provider:2")  # başka satıra kopyalanmış
    with pytest.raises(secretbox.SecretError):
        secretbox.decrypt(token, "other", "provider:1")  # başka amaç başka anahtar


def test_tampering_and_a_changed_key_are_detected(monkeypatch):
    token = secretbox.encrypt("x", "test")
    with pytest.raises(secretbox.SecretError):
        secretbox.decrypt(token[:-2] + ("A" if token[-2] != "A" else "B") + token[-1], "test")
    monkeypatch.setenv("UKUS_DATA_KEY", base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())
    with pytest.raises(secretbox.SecretError):
        secretbox.decrypt(token, "test")
    with pytest.raises(secretbox.SecretError):
        secretbox.decrypt("düz metin", "test")


def test_endpoint_key_helpers_fail_closed():
    sealed = secretbox.seal_endpoint_key(7, "sk-abc")
    assert secretbox.open_endpoint_key(7, sealed) == "sk-abc"
    assert secretbox.open_endpoint_key(8, sealed) is None
    assert secretbox.open_endpoint_key(7, None) is None


def test_without_a_data_key_it_derives_one_from_the_session_secret(monkeypatch):
    monkeypatch.delenv("UKUS_DATA_KEY", raising=False)
    assert secretbox.decrypt(secretbox.encrypt("x", "test"), "test") == "x"
    monkeypatch.setenv("UKUS_DATA_KEY", "kısa")
    with pytest.raises(RuntimeError):
        secretbox.encrypt("x", "test")
