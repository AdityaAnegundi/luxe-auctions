"""Authentication router: registration, login, JWT rotation, logout, and demo accounts."""

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.audit import record_audit_log
from backend.config import get_settings
from backend.database import get_db
from backend.models import Notification, User
from backend.rate_limit import enforce_rate_limit, get_client_ip
from backend.schemas import (
    DemoAccountOut,
    LoginRequest,
    MeResponse,
    MfaCodeRequest,
    MfaSetupResponse,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserPublic,
)
from backend.security import (
    clear_refresh_cookie,
    create_access_token,
    generate_unique_paddle_handle,
    get_current_user,
    hash_password,
    issue_refresh_token,
    revoke_refresh_family,
    rotate_refresh_token,
    set_refresh_cookie,
    verify_password,
)
from backend.totp import build_otpauth_uri, generate_totp_secret, verify_totp_code

router = APIRouter(prefix="/auth", tags=["auth"])

# Demo credentials match backend/seed.py — exposed ONLY when ENABLE_DEMO_LOGIN=true.
DEMO_PASSWORD_PLAIN = "LuxeDemo2026!"
DEMO_DIRECTORY: List[dict] = [
    {
        "email": "bidder@luxeauctions.com",
        "password": DEMO_PASSWORD_PLAIN,
        "full_name": "Claire Ashford",
        "paddle_handle": "Paddle #4018",
        "role": "bidder",
        "label": "Collector Bidder",
        "description": "Active bids, watchlist & won escrow invoice",
    },
    {
        "email": "rival@luxeauctions.com",
        "password": DEMO_PASSWORD_PLAIN,
        "full_name": "Henrik Lindqvist",
        "paddle_handle": "Paddle #7294",
        "role": "bidder",
        "label": "Rival Bidder",
        "description": "Test two-session live bidding & proxy duels",
    },
    {
        "email": "consignor@luxeauctions.com",
        "password": DEMO_PASSWORD_PLAIN,
        "full_name": "Julian Beaumont",
        "paddle_handle": "Paddle #1102",
        "role": "consignor",
        "label": "Estate Consignor",
        "description": "Submit luxury lots & track auction settlements",
    },
    {
        "email": "admin@luxeauctions.com",
        "password": DEMO_PASSWORD_PLAIN,
        "full_name": "Victoria Sterling",
        "paddle_handle": "Paddle #0001",
        "role": "admin",
        "label": "House Director",
        "description": "Approve lots, schedule windows & inspect audit logs",
    },
]


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_db),
) -> TokenResponse:
    settings = get_settings()
    await enforce_rate_limit(request, "auth_register", settings.auth_rate_limit_per_minute)

    email = payload.email.lower().strip()
    existing = await session.scalar(select(User.id).where(User.email == email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    password_hash = await hash_password(payload.password)
    paddle_handle = await generate_unique_paddle_handle(session)

    user = User(
        email=email,
        password_hash=password_hash,
        full_name=payload.full_name.strip(),
        paddle_handle=paddle_handle,
        role=payload.role,
        is_active=True,
        is_demo=False,
    )
    session.add(user)
    await session.flush()

    raw_refresh, _ = await issue_refresh_token(session, user, settings=settings)
    await record_audit_log(
        session=session,
        action="auth.registered",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        ip_address=get_client_ip(request),
        metadata={"role": user.role, "paddle_handle": user.paddle_handle},
    )
    await session.commit()

    access_token = create_access_token(user, settings)
    set_refresh_cookie(response, raw_refresh, settings)
    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        user=UserPublic.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_db),
) -> TokenResponse:
    settings = get_settings()
    await enforce_rate_limit(request, "auth_login", settings.auth_rate_limit_per_minute)

    email = payload.email.lower().strip()
    user = await session.scalar(select(User).where(User.email == email))
    valid = False
    if user is not None and user.is_active:
        valid = await verify_password(payload.password, user.password_hash)
    if not valid or user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    raw_refresh, _ = await issue_refresh_token(session, user, settings=settings)
    await record_audit_log(
        session=session,
        action="auth.login",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        ip_address=get_client_ip(request),
        metadata={"role": user.role},
    )
    await session.commit()

    access_token = create_access_token(user, settings)
    set_refresh_cookie(response, raw_refresh, settings)
    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        user=UserPublic.model_validate(user),
    )


@router.post("/refresh", response_model=TokenResponse)
async def refresh_session(
    request: Request,
    response: Response,
    body: Optional[RefreshRequest] = None,
    session: AsyncSession = Depends(get_db),
) -> TokenResponse:
    settings = get_settings()
    await enforce_rate_limit(request, "auth_refresh", settings.auth_rate_limit_per_minute * 2)

    # Prefer explicit request-body token for API clients; fall back to HttpOnly cookie for browsers.
    raw_token = (body.refresh_token if body and body.refresh_token else None) or request.cookies.get(
        settings.refresh_cookie_name
    )
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing refresh token.",
        )

    user, access_token, new_refresh = await rotate_refresh_token(
        session=session,
        raw_token=raw_token,
        settings=settings,
    )
    set_refresh_cookie(response, new_refresh, settings)
    return TokenResponse(
        access_token=access_token,
        refresh_token=new_refresh,
        user=UserPublic.model_validate(user),
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    response: Response,
    body: Optional[RefreshRequest] = None,
    session: AsyncSession = Depends(get_db),
) -> Response:
    settings = get_settings()
    raw_token = (body.refresh_token if body and body.refresh_token else None) or request.cookies.get(
        settings.refresh_cookie_name
    )
    await revoke_refresh_family(session, raw_token)
    clear_refresh_cookie(response, settings)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/me", response_model=MeResponse)
async def get_me(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> MeResponse:
    unread = await session.scalar(
        select(func.count(Notification.id)).where(
            Notification.user_id == current_user.id,
            Notification.is_read.is_(False),
        )
    )
    base = UserPublic.model_validate(current_user)
    return MeResponse(**base.model_dump(), unread_notifications=int(unread or 0))


@router.get("/demo-accounts", response_model=List[DemoAccountOut])
async def list_demo_accounts() -> List[DemoAccountOut]:
    settings = get_settings()
    if not settings.enable_demo_login:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Demo login is disabled.")
    return [DemoAccountOut(**item) for item in DEMO_DIRECTORY]


@router.post("/mfa/setup", response_model=MfaSetupResponse)
async def setup_mfa(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> MfaSetupResponse:
    user = await session.scalar(select(User).where(User.id == current_user.id))
    assert user is not None
    secret = generate_totp_secret()
    user.totp_secret = secret
    user.totp_enabled = False
    await session.commit()
    return MfaSetupResponse(
        secret=secret,
        otpauth_uri=build_otpauth_uri(user.email, secret),
        totp_enabled=False,
    )


@router.post("/mfa/verify")
async def verify_and_enable_mfa(
    payload: MfaCodeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> dict:
    user = await session.scalar(select(User).where(User.id == current_user.id))
    assert user is not None
    if not user.totp_secret:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Run MFA setup first.")
    if not verify_totp_code(user.totp_secret, payload.code):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid 6-digit authenticator code.")
    user.totp_enabled = True
    await record_audit_log(
        session=session,
        action="auth.mfa_enabled",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        ip_address=get_client_ip(request),
        metadata={},
    )
    await session.commit()
    return {"totp_enabled": True, "message": "RFC-6238 TOTP MFA enabled."}


@router.post("/mfa/disable")
async def disable_mfa(
    payload: MfaCodeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> dict:
    user = await session.scalar(select(User).where(User.id == current_user.id))
    assert user is not None
    if user.totp_enabled and not verify_totp_code(user.totp_secret, payload.code):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid authenticator code.")
    user.totp_enabled = False
    user.totp_secret = None
    await record_audit_log(
        session=session,
        action="auth.mfa_disabled",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        ip_address=get_client_ip(request),
        metadata={},
    )
    await session.commit()
    return {"totp_enabled": False, "message": "MFA disabled."}
