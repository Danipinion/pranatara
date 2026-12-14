import base64
import hashlib
import hmac
import secrets

from app.core.config import settings

_TOKEN_PREFIX = "v1:"


def _derive_key_material(secret: str) -> tuple[bytes, bytes]:
    enc_key = hashlib.sha256(f"pranatara-enc:{secret}".encode("utf-8")).digest()
    mac_key = hashlib.sha256(f"pranatara-mac:{secret}".encode("utf-8")).digest()
    return enc_key, mac_key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_integration_token(plain_token: str) -> str:
    """Encrypt an integration secret using an authenticated SHA-256 keystream."""
    enc_key, mac_key = _derive_key_material(settings.JWT_SECRET)
    nonce = secrets.token_bytes(16)
    plaintext = plain_token.encode("utf-8")
    stream = _keystream(enc_key, nonce, len(plaintext))
    ciphertext = bytes(a ^ b for a, b in zip(plaintext, stream))
    tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    blob = base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")
    return f"{_TOKEN_PREFIX}{blob}"


def decrypt_integration_token(encrypted_token: str) -> str:
    """Decrypt a stored integration token. Never log the return value."""
    if not encrypted_token:
        return ""
    if not encrypted_token.startswith(_TOKEN_PREFIX):
        try:
            return base64.urlsafe_b64decode(encrypted_token.encode("ascii")).decode("utf-8")
        except Exception as exc:
            raise ValueError("Format token terenkripsi tidak valid.") from exc

    raw = base64.urlsafe_b64decode(encrypted_token[len(_TOKEN_PREFIX) :].encode("ascii"))
    if len(raw) < 48:
        raise ValueError("Data token terenkripsi rusak.")
    nonce = raw[:16]
    tag = raw[16:48]
    ciphertext = raw[48:]

    enc_key, mac_key = _derive_key_material(settings.JWT_SECRET)
    expected_tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        raise ValueError("Verifikasi integritas token gagal.")

    stream = _keystream(enc_key, nonce, len(ciphertext))
    plaintext = bytes(a ^ b for a, b in zip(ciphertext, stream))
    return plaintext.decode("utf-8")
