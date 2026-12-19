"""Security utilities: Argon2id hashing, JWT rotation with reuse detection, and RBAC."""

import hashlib
import secrets
import uuid
from datetime import timedelta, timezone
from typing import Callable, Optional, Tuple

import anyio
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.config import Settings, get_settings
from backend.database import get_session_factory, utc_now
from backend.models import RefreshToken, User

_password_hasher = PasswordHasher(
    time_cost=2,
    memory_cost=65536,
    parallelism=2,
)
_bearer_scheme = HTTPBearer(auto_error=False)


def _hash_password_sync(password: str) -> str:
    return _password_hasher.hash(password)


def _verify_password_sync(password: str, password_hash: str) -> bool:
    try:
        return _password_hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError, ValueError):
        return False


async def hash_password(password: str) -> str:
    """Hash a password with Argon2id off the async event loop."""
    return await anyio.to_thread.run_sync(_hash_password_sync, password)


async def verify_password(password: str, password_hash: str) -> bool:
    """Verify a password against an Argon2id hash off the async event loop."""
    return await anyio.to_thread.run_sync(_verify_password_sync, password, password_hash)


def hash_token(raw_token: str) -> str:
    """SHA-256 hash opaque refresh tokens before database persistence."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_paddle_handle(seed_suffix: Optional[str] = None) -> str:
    """Generate an anonymized luxury paddle handle (e.g. 'Paddle #4821')."""
    if seed_suffix:
        return "Paddle #{}".format(seed_suffix)
    return "Paddle #{:04d}".format(1000 + secrets.randbelow(9000))


async def generate_unique_paddle_handle(session: AsyncSession) -> str:
    for _ in range(20):
        candidate = generate_paddle_handle()
        exists = await session.scalar(select(User.id).where(User.paddle_handle == candidate))
        if not exists:
            return candidate
    return "Paddle #{}".format(secrets.token_hex(3).upper())


def create_access_token(user: User, settings: Optional[Settings] = None) -> str:
    cfg = settings or get_settings()
    now = utc_now()
    expires = now + timedelta(minutes=cfg.access_token_expire_minutes)
    payload = {
        "sub": user.id,
        "role": user.role,
        "handle": user.paddle_handle,
        "type": "access",
        "jti": str(uuid.uuid4()),
        "iat": int(now.timestamp()),
        "exp": int(expires.timestamp()),
    }
    return jwt.encode(payload, cfg.jwt_secret_key, algorithm=cfg.jwt_algorithm)


def decode_access_token(token: str, settings: Optional[Settings] = None) -> dict:
    cfg = settings or get_settings()
    try:
        payload = jwt.decode(
            token,
            cfg.jwt_secret_key,
            algorithms=[cfg.jwt_algorithm],
            options={"require": ["sub", "exp", "type"]},
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc
    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type.",
        )
    return payload


async def issue_refresh_token(
    session: AsyncSession,
    user: User,
    family_id: Optional[str] = None,
    settings: Optional[Settings] = None,
) -> Tuple[str, RefreshToken]:
    """Create and persist a new opaque refresh token record."""
    cfg = settings or get_settings()
    raw_token = secrets.token_urlsafe(48)
    jti = str(uuid.uuid4())
    fam = family_id or str(uuid.uuid4())
    expires_at = utc_now() + timedelta(days=cfg.refresh_token_expire_days)

    record = RefreshToken(
        user_id=user.id,
        family_id=fam,
        jti=jti,
        token_hash=hash_token(raw_token),
        expires_at=expires_at,
    )
    session.add(record)
    await session.flush()
    return raw_token, record


async def rotate_refresh_token(
    session: AsyncSession,
    raw_token: str,
    settings: Optional[Settings] = None,
) -> Tuple[User, str, str]:
    """Rotate refresh token atomically; revoke entire family on reuse detection."""
    cfg = settings or get_settings()
    token_digest = hash_token(raw_token)
    now = utc_now()

    record = await session.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == token_digest)
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token.",
        )

    # Reuse detection: presenting an already-revoked token compromises the whole family.
    if record.revoked_at is not None:
        await session.execute(
            update(RefreshToken)
            .where(RefreshToken.family_id == record.family_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await session.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token reuse detected. Session family revoked.",
        )

    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        record.revoked_at = now
        await session.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired.",
        )

    user = await session.scalar(select(User).where(User.id == record.user_id))
    if user is None or not user.is_active:
        record.revoked_at = now
        await session.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or no longer exists.",
        )

    new_raw, new_record = await issue_refresh_token(
        session=session,
        user=user,
        family_id=record.family_id,
        settings=cfg,
    )
    record.revoked_at = now
    record.replaced_by_jti = new_record.jti
    await session.commit()

    access_token = create_access_token(user, cfg)
    return user, access_token, new_raw


async def revoke_refresh_family(session: AsyncSession, raw_token: Optional[str]) -> None:
    if not raw_token:
        return
    token_digest = hash_token(raw_token)
    record = await session.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == token_digest)
    )
    if record is None:
        return
    now = utc_now()
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == record.family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await session.commit()


def set_refresh_cookie(response: Response, raw_token: str, settings: Optional[Settings] = None) -> None:
    cfg = settings or get_settings()
    response.set_cookie(
        key=cfg.refresh_cookie_name,
        value=raw_token,
        max_age=cfg.refresh_token_expire_days * 86400,
        httponly=True,
        secure=cfg.cookie_secure,
        samesite=cfg.cookie_samesite,
        path="/",
    )


def clear_refresh_cookie(response: Response, settings: Optional[Settings] = None) -> None:
    cfg = settings or get_settings()
    response.delete_cookie(key=cfg.refresh_cookie_name, path="/")


def extract_bearer_token(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials],
) -> Optional[str]:
    if credentials and credentials.scheme.lower() == "bearer":
        return credentials.credentials
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return None


async def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> User:
    token = extract_bearer_token(request, credentials)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    payload = decode_access_token(token)
    user_id = payload.get("sub")
    # Use a short-lived session so handlers that open their own write transaction
    # (e.g., place_bid) never hold two pooled DB connections simultaneously.
    async with get_session_factory()() as session:
        user = await session.scalar(select(User).where(User.id == user_id))
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account not found or inactive.",
        )
    return user


async def get_optional_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> Optional[User]:
    token = extract_bearer_token(request, credentials)
    if not token:
        return None
    try:
        payload = decode_access_token(token)
    except HTTPException:
        return None
    user_id = payload.get("sub")
    async with get_session_factory()() as session:
        user = await session.scalar(select(User).where(User.id == user_id))
    if user is None or not user.is_active:
        return None
    return user


def require_roles(*allowed_roles: str) -> Callable:
    async def _dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this action.",
            )
        return current_user

    return _dependency
