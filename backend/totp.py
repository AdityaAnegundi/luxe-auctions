"""Pure-Python RFC-6238 TOTP (Base32 + HMAC-SHA1, 30s window, stdlib only)."""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from typing import Optional
from urllib.parse import quote

TOTP_PERIOD_SECONDS = 30
TOTP_DIGITS = 6
TOTP_ISSUER = "LuxeAuctions"


def generate_totp_secret(num_bytes: int = 20) -> str:
    """Generate a cryptographically random Base32 TOTP secret (unpadded)."""
    return base64.b32encode(secrets.token_bytes(num_bytes)).decode("ascii").rstrip("=")


def _normalize_secret(secret: str) -> bytes:
    cleaned = secret.strip().replace(" ", "").upper()
    pad = (-len(cleaned)) % 8
    return base64.b32decode(cleaned + ("=" * pad), casefold=True)


def compute_totp_code(
    secret: str,
    timestamp: Optional[float] = None,
    step_offset: int = 0,
    period: int = TOTP_PERIOD_SECONDS,
    digits: int = TOTP_DIGITS,
) -> str:
    """Compute a single RFC-6238 6-digit HOTP/TOTP code for the given counter window."""
    key = _normalize_secret(secret)
    ts = int(time.time() if timestamp is None else timestamp)
    counter = (ts // period) + step_offset
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    binary = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    otp = binary % (10 ** digits)
    return str(otp).zfill(digits)


def verify_totp_code(
    secret: Optional[str],
    code: Optional[str],
    timestamp: Optional[float] = None,
    window: int = 1,
) -> bool:
    """Verify a 6-digit TOTP code with +-window step clock-skew tolerance (constant-time)."""
    if not secret or not code:
        return False
    cleaned = code.strip().replace(" ", "").replace("-", "")
    if len(cleaned) != TOTP_DIGITS or not cleaned.isdigit():
        return False
    ts = time.time() if timestamp is None else timestamp
    matched = False
    for offset in range(-window, window + 1):
        expected = compute_totp_code(secret, timestamp=ts, step_offset=offset)
        if hmac.compare_digest(expected, cleaned):
            matched = True
    return matched


def build_otpauth_uri(
    account_email: str,
    secret: str,
    issuer: str = TOTP_ISSUER,
) -> str:
    """Build standard otpauth:// URI compatible with Google Authenticator, Authy & 1Password."""
    label = quote("{}:{}".format(issuer, account_email))
    return "otpauth://totp/{}?secret={}&issuer={}&algorithm=SHA1&digits={}&period={}".format(
        label,
        secret.strip().upper(),
        quote(issuer),
        TOTP_DIGITS,
        TOTP_PERIOD_SECONDS,
    )
