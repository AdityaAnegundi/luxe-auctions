"""SQLAlchemy 2.0 ORM models for LuxeAuctions."""

import uuid
from datetime import datetime
from typing import List, Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.database import Base, UTCDateTime, utc_now


def _uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(140), nullable=False)
    paddle_handle: Mapped[str] = mapped_column(String(40), nullable=False, unique=True, index=True)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="bidder")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    credit_limit_cents: Mapped[int] = mapped_column(BigInteger, nullable=False, default=250_000_000)
    credit_request_status: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    credit_request_cents: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    totp_secret: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    totp_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)

    __table_args__ = (
        CheckConstraint("role IN ('bidder', 'consignor', 'admin')", name="ck_users_role"),
        CheckConstraint("credit_limit_cents >= 0", name="ck_users_credit_limit_non_negative"),
    )


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    family_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    jti: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    revoked_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)
    replaced_by_jti: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)

    __table_args__ = (Index("ix_refresh_user_family", "user_id", "family_id"),)


class Lot(Base):
    __tablename__ = "lots"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    lot_number: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    subtitle: Mapped[str] = mapped_column(String(240), nullable=False, default="")
    maker: Mapped[str] = mapped_column(String(140), nullable=False)
    year_label: Mapped[str] = mapped_column(String(40), nullable=False, default="")
    category: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)

    # Authenticity & condition report
    condition_grade: Mapped[str] = mapped_column(String(64), nullable=False, default="Mint / Museum Grade")
    authenticity_cert: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    inspector_name: Mapped[str] = mapped_column(String(120), nullable=False, default="LuxeAuctions House Specialist")
    condition_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")

    # 3D WebGL Glass Vitrine fields
    model_variant: Mapped[str] = mapped_column(String(64), nullable=False, default="default")
    model_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    model_palette_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    annotations_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")

    # Vault & architectural floorplan location fields
    vault_region: Mapped[str] = mapped_column(String(64), nullable=False, default="Europe", index=True)
    vault_location: Mapped[str] = mapped_column(String(160), nullable=False, default="Geneva Rue du Rhône Vault")
    salon_wing: Mapped[str] = mapped_column(String(64), nullable=False, default="Horology Vault", index=True)
    map_x: Mapped[float] = mapped_column(Float, nullable=False, default=49.6)
    map_y: Mapped[float] = mapped_column(Float, nullable=False, default=22.2)
    floor_x: Mapped[float] = mapped_column(Float, nullable=False, default=24.0)
    floor_y: Mapped[float] = mapped_column(Float, nullable=False, default=24.0)

    # Ownership & lifecycle
    consignor_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending_review", index=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # Monetary amounts in integer cents (BigInteger prevents float rounding)
    estimate_low_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    estimate_high_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    starting_price_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    reserve_price_cents: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    current_price_cents: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)

    # Bidding state + optimistic locking version
    high_bidder_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    winner_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    winning_bid_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    bid_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    reserve_met: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    # Schedule & soft close
    starts_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)
    ends_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)
    original_ends_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)
    extension_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_featured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    closed_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)

    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, onupdate=utc_now)

    # Relationships
    images: Mapped[List["LotImage"]] = relationship(
        back_populates="lot", cascade="all, delete-orphan", order_by="LotImage.sort_order"
    )
    provenance_events: Mapped[List["ProvenanceEvent"]] = relationship(
        back_populates="lot", cascade="all, delete-orphan", order_by="ProvenanceEvent.sort_order"
    )
    high_bidder: Mapped[Optional[User]] = relationship("User", foreign_keys=[high_bidder_id])
    winner: Mapped[Optional[User]] = relationship("User", foreign_keys=[winner_id])
    consignor: Mapped[User] = relationship("User", foreign_keys=[consignor_id])

    __table_args__ = (
        CheckConstraint(
            "category IN ('watches', 'cars', 'art', 'jewelry')",
            name="ck_lots_category",
        ),
        CheckConstraint(
            "status IN ('draft', 'pending_review', 'approved', 'rejected', 'upcoming', 'live', 'closed', 'passed', 'sold')",
            name="ck_lots_status",
        ),
        CheckConstraint("starting_price_cents > 0", name="ck_lots_starting_positive"),
        CheckConstraint("estimate_low_cents > 0", name="ck_lots_estimate_low_positive"),
        CheckConstraint("estimate_high_cents >= estimate_low_cents", name="ck_lots_estimate_range"),
        CheckConstraint("current_price_cents >= 0", name="ck_lots_current_non_negative"),
        CheckConstraint("version >= 1", name="ck_lots_version_positive"),
        CheckConstraint(
            "salon_wing IN ('Horology Vault', 'Coachworks Pavilion', 'High Jewelry Salon', 'Fine Art Gallery')",
            name="ck_lots_salon_wing",
        ),
        CheckConstraint("map_x >= 0 AND map_x <= 100", name="ck_lots_map_x_range"),
        CheckConstraint("map_y >= 0 AND map_y <= 100", name="ck_lots_map_y_range"),
        CheckConstraint("floor_x >= 0 AND floor_x <= 100", name="ck_lots_floor_x_range"),
        CheckConstraint("floor_y >= 0 AND floor_y <= 100", name="ck_lots_floor_y_range"),
        Index("ix_lots_status_ends_at", "status", "ends_at"),
        Index("ix_lots_category_status", "category", "status"),
        Index("ix_lots_current_price", "current_price_cents"),
        Index("ix_lots_region_wing", "vault_region", "salon_wing"),
    )


class LotImage(Base):
    __tablename__ = "lot_images"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    alt_text: Mapped[str] = mapped_column(String(240), nullable=False, default="")
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    lot: Mapped[Lot] = relationship(back_populates="images")

    __table_args__ = (Index("ix_lot_images_lot_sort", "lot_id", "sort_order"),)


class ProvenanceEvent(Base):
    __tablename__ = "provenance_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    year_label: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    location: Mapped[str] = mapped_column(String(140), nullable=False, default="")
    details: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    lot: Mapped[Lot] = relationship(back_populates="provenance_events")


class Bid(Base):
    __tablename__ = "bids"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    bidder_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    sequence_no: Mapped[int] = mapped_column(Integer, nullable=False)
    amount_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="accepted")
    is_auto: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    triggered_soft_close: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    client_request_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)

    bidder: Mapped[User] = relationship("User")

    __table_args__ = (
        CheckConstraint(
            "status IN ('accepted', 'auto_accepted', 'outbid_by_proxy')",
            name="ck_bids_status",
        ),
        CheckConstraint("amount_cents > 0", name="ck_bids_amount_positive"),
        UniqueConstraint("lot_id", "sequence_no", name="uq_bids_lot_sequence"),
        Index(
            "uq_bids_winning_amount",
            "lot_id",
            "amount_cents",
            unique=True,
            sqlite_where=text("status IN ('accepted', 'auto_accepted')"),
            postgresql_where=text("status IN ('accepted', 'auto_accepted')"),
        ),
        Index(
            "uq_bids_idempotency",
            "lot_id",
            "bidder_id",
            "client_request_id",
            unique=True,
            sqlite_where=text("client_request_id IS NOT NULL"),
            postgresql_where=text("client_request_id IS NOT NULL"),
        ),
        Index("ix_bids_lot_created", "lot_id", "created_at"),
    )


class ProxyBid(Base):
    __tablename__ = "proxy_bids"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    bidder_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    max_amount_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, onupdate=utc_now)

    __table_args__ = (
        CheckConstraint("max_amount_cents > 0", name="ck_proxy_max_positive"),
        UniqueConstraint("lot_id", "bidder_id", name="uq_proxy_lot_bidder"),
        Index("ix_proxy_lookup", "lot_id", "is_active", "max_amount_cents", "created_at"),
    )


class WatchlistItem(Base):
    __tablename__ = "watchlist_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)

    __table_args__ = (UniqueConstraint("user_id", "lot_id", name="uq_watchlist_user_lot"),)


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    lot_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="CASCADE"), nullable=True
    )
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)

    __table_args__ = (Index("ix_notifications_user_read", "user_id", "is_read", "created_at"),)


class EscrowInvoice(Base):
    __tablename__ = "escrow_invoices"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    invoice_number: Mapped[str] = mapped_column(String(48), nullable=False, unique=True)
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="RESTRICT"), nullable=False, unique=True
    )
    buyer_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    hammer_price_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    buyers_premium_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    insurance_shipping_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    total_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    wire_reference: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending_escrow")
    fulfillment_stage: Mapped[str] = mapped_column(String(32), nullable=False, default="escrow_pending")
    fulfillment_updated_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)
    fulfillment_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    issued_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)
    paid_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)

    lot: Mapped[Lot] = relationship("Lot")

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending_escrow', 'paid_mock', 'released')",
            name="ck_invoices_status",
        ),
        CheckConstraint(
            "fulfillment_stage IN ('escrow_pending', 'escrow_funded', 'vault_inspection', 'delivered')",
            name="ck_invoices_fulfillment_stage",
        ),
    )


class LedgerEntry(Base):
    """Immutable double-entry escrow & buying-power ledger rows."""

    __tablename__ = "ledger_entries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    lot_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="SET NULL"), nullable=True, index=True
    )
    bid_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("bids.id", ondelete="SET NULL"), nullable=True
    )
    entry_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    direction: Mapped[str] = mapped_column(String(10), nullable=False)
    amount_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    balance_after_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    hold_total_after_cents: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    reference_code: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    description: Mapped[str] = mapped_column(String(280), nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, index=True)

    __table_args__ = (
        CheckConstraint(
            "entry_type IN ('deposit', 'hold', 'release', 'settlement', 'buyers_premium', 'credit_adjustment')",
            name="ck_ledger_entry_type",
        ),
        CheckConstraint("direction IN ('credit', 'debit')", name="ck_ledger_direction"),
        CheckConstraint("amount_cents > 0", name="ck_ledger_amount_positive"),
        Index("ix_ledger_user_lot", "user_id", "lot_id", "entry_type"),
    )


class Certificate(Base):
    """Deterministic SHA-256 provenance & hammer authenticity certificate."""

    __tablename__ = "certificates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    cert_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="RESTRICT"), nullable=False, unique=True
    )
    invoice_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("escrow_invoices.id", ondelete="SET NULL"), nullable=True
    )
    winner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    winner_handle: Mapped[str] = mapped_column(String(40), nullable=False)
    lot_number: Mapped[str] = mapped_column(String(32), nullable=False)
    lot_title: Mapped[str] = mapped_column(String(200), nullable=False)
    maker: Mapped[str] = mapped_column(String(140), nullable=False)
    vault_location: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    authenticity_cert: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    hammer_price_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    buyers_premium_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    total_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    issued_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now)


class RiskAlert(Base):
    """Shill-bidding and anomaly alerts produced by the deterministic risk scorer."""

    __tablename__ = "risk_alerts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    bid_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("bids.id", ondelete="SET NULL"), nullable=True
    )
    bidder_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    severity: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    risk_score: Mapped[int] = mapped_column(Integer, nullable=False)
    rule_code: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    summary: Mapped[str] = mapped_column(String(240), nullable=False)
    details_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open", index=True)
    reviewed_by_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, index=True)

    __table_args__ = (
        CheckConstraint("severity IN ('low', 'medium', 'high')", name="ck_risk_severity"),
        CheckConstraint("status IN ('open', 'approved', 'flagged')", name="ck_risk_status"),
        CheckConstraint("risk_score >= 0 AND risk_score <= 100", name="ck_risk_score_bounds"),
    )


class WebhookEndpoint(Base):
    """Registered outbound webhook subscriptions signed with HMAC-SHA256."""

    __tablename__ = "webhook_endpoints"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    secret: Mapped[str] = mapped_column(String(128), nullable=False)
    events_json: Mapped[str] = mapped_column(Text, nullable=False, default='["*"]')
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, index=True)


class WebhookDelivery(Base):
    """Immutable log of signed outbound webhook delivery attempts."""

    __tablename__ = "webhook_deliveries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    endpoint_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("webhook_endpoints.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    signature: Mapped[str] = mapped_column(String(128), nullable=False)
    status_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, index=True)


class EveningSaleSession(Base):
    """Stateful Live Evening Sale auctioneer session driving synchronized lot stage calls."""

    __tablename__ = "evening_sale_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(160), nullable=False, default="LuxeAuctions Geneva Evening Sale")
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="idle", index=True)
    lot_queue_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    current_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    call_stage: Mapped[str] = mapped_column(String(24), nullable=False, default="on_the_block")
    started_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, onupdate=utc_now)

    __table_args__ = (
        CheckConstraint(
            "status IN ('idle', 'live', 'paused', 'ended')",
            name="ck_evening_sale_status",
        ),
        CheckConstraint(
            "call_stage IN ('on_the_block', 'going_once', 'going_twice', 'fair_warning', 'hammer_down', 'passed')",
            name="ck_evening_sale_call_stage",
        ),
    )


class ComparableSale(Base):
    """Historical benchmark auction results used by the explainable valuation engine."""

    __tablename__ = "comparable_sales"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    category: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    house_name: Mapped[str] = mapped_column(String(120), nullable=False)
    sale_year: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    hammer_price_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    condition_grade: Mapped[str] = mapped_column(String(64), nullable=False)
    provenance_tier: Mapped[str] = mapped_column(String(32), nullable=False, default="museum")
    reference_code: Mapped[str] = mapped_column(String(64), nullable=False, index=True)

    __table_args__ = (
        CheckConstraint("hammer_price_cents > 0", name="ck_comparable_sales_price_positive"),
    )


class PrivateOffer(Base):
    """Private Treaty negotiation offers on closed-unsold ('passed') lots."""

    __tablename__ = "private_offers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    lot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("lots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    buyer_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    offer_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    counter_cents: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending", index=True)
    note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    expires_at: Mapped[Optional[datetime]] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, index=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, onupdate=utc_now)

    lot: Mapped[Lot] = relationship("Lot")
    buyer: Mapped[User] = relationship("User", foreign_keys=[buyer_id])

    __table_args__ = (
        CheckConstraint("offer_cents > 0", name="ck_private_offers_amount_positive"),
        CheckConstraint(
            "status IN ('pending', 'countered', 'accepted', 'rejected', 'withdrawn')",
            name="ck_private_offers_status",
        ),
        Index("ix_private_offers_lot_status", "lot_id", "status"),
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    actor_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    metadata_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    chain_seq: Mapped[int] = mapped_column(Integer, nullable=False, default=1, index=True)
    prev_hash: Mapped[str] = mapped_column(String(64), nullable=False, default=("0" * 64))
    entry_hash: Mapped[str] = mapped_column(String(64), nullable=False, default="", index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now, index=True)

    actor: Mapped[Optional[User]] = relationship("User")

    __table_args__ = (Index("ix_audit_entity", "entity_type", "entity_id"),)
