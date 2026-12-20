"""Pydantic v2 request and response schemas (Python 3.9+ compatible annotations)."""

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

# ── Auth ──────────────────────────────────────────────────────────────────────


class UserPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    full_name: str
    paddle_handle: str
    role: str
    is_active: bool
    is_demo: bool
    credit_limit_cents: int = 250_000_000
    totp_enabled: bool = False
    created_at: datetime


class MeResponse(UserPublic):
    unread_notifications: int = 0


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=2, max_length=140)
    role: str = Field(default="bidder")

    @field_validator("role")
    @classmethod
    def validate_self_register_role(cls, value: str) -> str:
        normalized = value.lower().strip()
        if normalized not in ("bidder", "consignor"):
            raise ValueError("Self-registration is restricted to 'bidder' or 'consignor' roles.")
        return normalized


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: Optional[str] = None


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    user: UserPublic


class DemoAccountOut(BaseModel):
    email: str
    password: str
    full_name: str
    paddle_handle: str
    role: str
    label: str
    description: str


# ── Lots & 3D Vitrine Metadata ────────────────────────────────────────────────


class LotImageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    url: str
    alt_text: str
    is_primary: bool
    sort_order: int


class LotImageInput(BaseModel):
    url: str = Field(min_length=1, max_length=500)
    alt_text: str = Field(default="", max_length=240)
    is_primary: bool = False


class ProvenanceEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    year_label: str
    title: str
    location: str
    details: str
    sort_order: int


class ProvenanceEventInput(BaseModel):
    year_label: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=200)
    location: str = Field(default="", max_length=140)
    details: str = Field(default="", max_length=1000)


class SpatialAnnotation(BaseModel):
    id: str = ""
    label: str = Field(min_length=1, max_length=80)
    detail: str = Field(default="", max_length=320)
    part: str = "body"
    position: List[float] = Field(default_factory=lambda: [0.0, 0.5, 0.0])


class UpdateAnnotationsRequest(BaseModel):
    annotations: List[SpatialAnnotation] = Field(default_factory=list)


class BidOut(BaseModel):
    id: str
    lot_id: str
    sequence_no: int
    amount_cents: int
    bidder_handle: str
    status: str
    is_auto: bool
    triggered_soft_close: bool
    is_mine: bool = False
    created_at: datetime


VALID_SALON_WINGS = (
    "Horology Vault",
    "Coachworks Pavilion",
    "High Jewelry Salon",
    "Fine Art Gallery",
)


class LotSummaryOut(BaseModel):
    id: str
    lot_number: str
    title: str
    subtitle: str
    maker: str
    year_label: str
    category: str
    status: str
    condition_grade: str
    estimate_low_cents: int
    estimate_high_cents: int
    starting_price_cents: int
    current_price_cents: int
    min_next_bid_cents: int
    bid_count: int
    reserve_status: str  # met | not_met | no_reserve
    high_bidder_handle: Optional[str] = None
    primary_image_url: Optional[str] = None
    model_variant: str = "default"
    model_url: Optional[str] = None
    vault_region: str = "Europe"
    vault_location: str = "Geneva Rue du Rhône Vault"
    salon_wing: str = "Horology Vault"
    map_x: float = 49.6
    map_y: float = 22.2
    floor_x: float = 24.0
    floor_y: float = 24.0
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    extension_count: int = 0
    is_featured: bool = False
    is_watched: bool = False
    you_are_leading: bool = False


class LotDetailOut(LotSummaryOut):
    description: str
    authenticity_cert: str
    inspector_name: str
    condition_notes: str
    consignor_handle: str
    is_own_lot: bool = False
    original_ends_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    winner_handle: Optional[str] = None
    you_won: bool = False
    buyers_premium_bps: int = 2000
    my_proxy_max_cents: Optional[int] = None
    cert_hash: Optional[str] = None
    model_palette: Dict[str, Any] = Field(default_factory=dict)
    annotations: List[SpatialAnnotation] = Field(default_factory=list)
    images: List[LotImageOut] = Field(default_factory=list)
    provenance_events: List[ProvenanceEventOut] = Field(default_factory=list)
    recent_bids: List[BidOut] = Field(default_factory=list)
    server_now: datetime


class LotAdminOut(LotDetailOut):
    reserve_price_cents: Optional[int] = None
    consignor_email: Optional[str] = None
    rejection_reason: Optional[str] = None


class CatalogListResponse(BaseModel):
    items: List[LotSummaryOut]
    total: int
    page: int
    page_size: int
    pages: int
    server_now: datetime


class BidListResponse(BaseModel):
    items: List[BidOut]
    total: int
    server_now: datetime


# ── Bidding ───────────────────────────────────────────────────────────────────


class PlaceBidRequest(BaseModel):
    amount_cents: int = Field(gt=0)
    is_proxy: bool = False
    client_request_id: Optional[str] = Field(default=None, max_length=80)


class PlaceBidResponse(BaseModel):
    outcome: str  # accepted | auto_accepted | outbid_by_proxy | proxy_updated
    message: str
    idempotent_replay: bool = False
    bid: Optional[BidOut] = None
    current_price_cents: int
    min_next_bid_cents: int
    high_bidder_handle: Optional[str] = None
    you_are_leading: bool
    bid_count: int
    reserve_status: str
    my_proxy_max_cents: Optional[int] = None
    ends_at: Optional[datetime] = None
    extended: bool = False
    extension_count: int = 0
    server_now: datetime


class WatchlistToggleResponse(BaseModel):
    lot_id: str
    is_watched: bool


# ── Dashboard, Invoices & Notifications ───────────────────────────────────────


class BidderLotEntry(BaseModel):
    lot: LotSummaryOut
    my_highest_bid_cents: int
    my_proxy_max_cents: Optional[int] = None
    position: str  # winning | outbid | won | lost


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    lot_id: Optional[str] = None
    type: str
    title: str
    body: str
    is_read: bool
    created_at: datetime


class BuyersPremiumTierOut(BaseModel):
    label: str
    rate_bps: int
    taxable_cents: int
    fee_cents: int


class EscrowInvoiceOut(BaseModel):
    id: str
    invoice_number: str
    lot_id: str
    lot_number: str
    lot_title: str
    lot_image_url: Optional[str] = None
    hammer_price_cents: int
    buyers_premium_cents: int
    buyers_premium_breakdown: List[BuyersPremiumTierOut] = Field(default_factory=list)
    insurance_shipping_cents: int
    total_cents: int
    wire_reference: str
    status: str
    fulfillment_stage: str = "escrow_pending"
    fulfillment_updated_at: Optional[datetime] = None
    fulfillment_notes: str = ""
    cert_hash: Optional[str] = None
    issued_at: datetime
    paid_at: Optional[datetime] = None


class LedgerEntryOut(BaseModel):
    id: str
    lot_id: Optional[str] = None
    bid_id: Optional[str] = None
    entry_type: str
    direction: str
    amount_cents: int
    balance_after_cents: int
    hold_total_after_cents: int
    reference_code: str
    description: str
    created_at: str


class WalletSummaryOut(BaseModel):
    credit_limit_cents: int
    available_cents: int
    held_cents: int
    total_equity_cents: int
    credit_request_status: Optional[str] = None
    credit_request_cents: Optional[int] = None
    entries: List[LedgerEntryOut] = Field(default_factory=list)


class CreditIncreaseRequest(BaseModel):
    requested_limit_cents: int = Field(gt=0)


class AdminCreditReviewRequest(BaseModel):
    action: str  # approve | decline


class FulfillmentUpdateRequest(BaseModel):
    fulfillment_stage: str
    fulfillment_notes: str = Field(default="", max_length=1000)

    @field_validator("fulfillment_stage")
    @classmethod
    def validate_stage(cls, value: str) -> str:
        norm = value.strip().lower()
        allowed = ("escrow_pending", "escrow_funded", "vault_inspection", "delivered")
        if norm not in allowed:
            raise ValueError("Stage must be one of: {}.".format(", ".join(allowed)))
        return norm


class SimulateRequest(BaseModel):
    action: str = Field(default="start")  # start | stop
    intensity: str = Field(default="competitive")  # calm | competitive | fierce


class RiskAlertOut(BaseModel):
    id: str
    lot_id: str
    lot_number: Optional[str] = None
    bid_id: Optional[str] = None
    bidder_handle: Optional[str] = None
    severity: str
    risk_score: int
    rule_code: str
    summary: str
    details: Dict[str, Any] = Field(default_factory=dict)
    status: str
    reviewed_at: Optional[datetime] = None
    created_at: datetime


class RiskReviewRequest(BaseModel):
    action: str  # approve | flag


class MfaSetupResponse(BaseModel):
    secret: str
    otpauth_uri: str
    totp_enabled: bool


class MfaCodeRequest(BaseModel):
    code: str = Field(min_length=6, max_length=12)


class WebhookCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    url: str = Field(min_length=8, max_length=500)
    secret: Optional[str] = Field(default=None, max_length=128)
    events: List[str] = Field(default_factory=lambda: ["bid.placed", "lot.extended", "lot.closed", "risk.flagged"])


class WebhookEndpointOut(BaseModel):
    id: str
    name: str
    url: str
    secret_preview: str
    events: List[str]
    is_active: bool
    created_at: datetime


class WebhookDeliveryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    endpoint_id: str
    event_type: str
    payload_json: str
    signature: str
    status_code: Optional[int] = None
    attempt_count: int
    status: str
    error_message: Optional[str] = None
    created_at: datetime


# ── Consignor & Admin ─────────────────────────────────────────────────────────


class ConsignorLotCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    subtitle: str = Field(default="", max_length=240)
    maker: str = Field(min_length=2, max_length=140)
    year_label: str = Field(default="", max_length=40)
    category: str
    description: str = Field(min_length=10, max_length=4000)
    condition_grade: str = Field(default="Excellent", max_length=64)
    authenticity_cert: str = Field(default="", max_length=120)
    inspector_name: str = Field(default="LuxeAuctions House Specialist", max_length=120)
    condition_notes: str = Field(default="", max_length=2000)
    estimate_low_cents: int = Field(gt=0)
    estimate_high_cents: int = Field(gt=0)
    starting_price_cents: int = Field(gt=0)
    reserve_price_cents: Optional[int] = Field(default=None, gt=0)
    model_variant: str = Field(default="default", max_length=64)
    model_url: Optional[str] = Field(default=None, max_length=500)
    vault_region: str = Field(default="Europe", min_length=2, max_length=64)
    vault_location: str = Field(default="Geneva Rue du Rhône Vault", min_length=2, max_length=160)
    salon_wing: Optional[str] = Field(default=None, max_length=64)
    map_x: float = Field(default=49.6, ge=0.0, le=100.0)
    map_y: float = Field(default=22.2, ge=0.0, le=100.0)
    floor_x: float = Field(default=24.0, ge=0.0, le=100.0)
    floor_y: float = Field(default=24.0, ge=0.0, le=100.0)
    model_palette: Dict[str, Any] = Field(default_factory=dict)
    annotations: List[SpatialAnnotation] = Field(default_factory=list)
    images: List[LotImageInput] = Field(default_factory=list)
    provenance_events: List[ProvenanceEventInput] = Field(default_factory=list)
    submit_immediately: bool = True

    @field_validator("salon_wing")
    @classmethod
    def validate_salon_wing(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if cleaned not in VALID_SALON_WINGS:
            raise ValueError("Invalid salon_wing. Must be one of: {}.".format(", ".join(VALID_SALON_WINGS)))
        return cleaned

    @field_validator("category")
    @classmethod
    def validate_category(cls, value: str) -> str:
        norm = value.lower().strip()
        if norm not in ("watches", "cars", "art", "jewelry"):
            raise ValueError("Category must be watches, cars, art, or jewelry.")
        return norm


class ConsignorLotUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=200)
    subtitle: Optional[str] = Field(default=None, max_length=240)
    description: Optional[str] = Field(default=None, min_length=10, max_length=4000)
    condition_grade: Optional[str] = Field(default=None, max_length=64)
    condition_notes: Optional[str] = Field(default=None, max_length=2000)
    estimate_low_cents: Optional[int] = Field(default=None, gt=0)
    estimate_high_cents: Optional[int] = Field(default=None, gt=0)
    starting_price_cents: Optional[int] = Field(default=None, gt=0)
    reserve_price_cents: Optional[int] = Field(default=None, gt=0)
    vault_region: Optional[str] = Field(default=None, min_length=2, max_length=64)
    vault_location: Optional[str] = Field(default=None, min_length=2, max_length=160)
    salon_wing: Optional[str] = Field(default=None, max_length=64)
    map_x: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    map_y: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    floor_x: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    floor_y: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    submit_for_review: bool = False

    @field_validator("salon_wing")
    @classmethod
    def validate_update_salon_wing(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if cleaned not in VALID_SALON_WINGS:
            raise ValueError("Invalid salon_wing. Must be one of: {}.".format(", ".join(VALID_SALON_WINGS)))
        return cleaned


class AdminLotLocationUpdate(BaseModel):
    vault_region: Optional[str] = Field(default=None, min_length=2, max_length=64)
    vault_location: Optional[str] = Field(default=None, min_length=2, max_length=160)
    salon_wing: Optional[str] = Field(default=None, max_length=64)
    map_x: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    map_y: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    floor_x: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    floor_y: Optional[float] = Field(default=None, ge=0.0, le=100.0)

    @field_validator("salon_wing")
    @classmethod
    def validate_admin_salon_wing(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if cleaned not in VALID_SALON_WINGS:
            raise ValueError("Invalid salon_wing. Must be one of: {}.".format(", ".join(VALID_SALON_WINGS)))
        return cleaned


class ConsignorSummaryResponse(BaseModel):
    lots: List[LotAdminOut]
    total_lots: int
    live_count: int
    pending_count: int
    gross_hammer_cents: int


class AdminApproveRequest(BaseModel):
    starts_at: Optional[datetime] = None
    ends_at: datetime
    is_featured: bool = False


class AdminRejectRequest(BaseModel):
    rejection_reason: str = Field(min_length=3, max_length=1000)


class AdminScheduleRequest(BaseModel):
    starts_at: datetime
    ends_at: datetime


class AdminOverviewResponse(BaseModel):
    live_lots: int
    upcoming_lots: int
    closed_lots: int
    pending_approvals: int
    total_bids: int
    active_bidders: int
    live_volume_cents: int
    closed_volume_cents: int
    reserve_met_ratio: float
    server_now: datetime


class AuditLogOut(BaseModel):
    id: str
    actor_id: Optional[str] = None
    actor_email: Optional[str] = None
    actor_handle: Optional[str] = None
    action: str
    entity_type: str
    entity_id: str
    ip_address: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)
    chain_seq: Optional[int] = None
    prev_hash: Optional[str] = None
    entry_hash: Optional[str] = None
    created_at: datetime


class AuditLogListResponse(BaseModel):
    items: List[AuditLogOut]
    total: int
    page: int
    page_size: int


class AuditVerifyResponse(BaseModel):
    valid: bool
    total_checked: int
    first_broken_id: Optional[str] = None
    latest_hash: str


class ValuationFactorOut(BaseModel):
    label: str
    impact_pct: float
    impact_cents: int
    rationale: str


class ComparableSaleOut(BaseModel):
    id: str
    category: str
    title: str
    house_name: str
    sale_year: int
    hammer_price_cents: int
    condition_grade: str
    provenance_tier: str
    reference_code: str
    relevance_score: float


class ValuationReportOut(BaseModel):
    lot_id: str
    lot_number: str
    category: str
    comp_median_cents: int
    expected_low_cents: int
    expected_mid_cents: int
    expected_high_cents: int
    confidence_score: int
    factors: List[ValuationFactorOut]
    comparables: List[ComparableSaleOut]


class EveningSaleStartRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=160)
    lot_ids: Optional[List[str]] = None


class EveningSaleCallRequest(BaseModel):
    call_stage: Literal[
        "on_the_block",
        "going_once",
        "going_twice",
        "fair_warning",
        "hammer_down",
        "passed",
    ]


class EveningSaleSessionOut(BaseModel):
    id: str
    title: str
    status: str
    lot_queue: List[str]
    current_index: int
    call_stage: str
    started_at: Optional[datetime] = None
    updated_at: datetime


class EveningSaleQueueItemOut(BaseModel):
    id: str
    lot_number: str
    title: str
    maker: str
    status: str
    current_price_cents: int
    estimate_low_cents: int
    estimate_high_cents: int
    primary_image_url: Optional[str] = None
    salon_wing: str
    is_current: bool = False


class EveningSaleStateOut(BaseModel):
    session: Optional[EveningSaleSessionOut] = None
    active_lot: Optional[Dict[str, Any]] = None
    queue_preview: List[EveningSaleQueueItemOut] = Field(default_factory=list)
    recent_events: List[Dict[str, Any]] = Field(default_factory=list)
    server_now: datetime


class PrivateOfferCreateRequest(BaseModel):
    offer_cents: int = Field(gt=0)
    note: str = Field(default="", max_length=1000)


class PrivateOfferCounterRequest(BaseModel):
    counter_cents: int = Field(gt=0)
    note: str = Field(default="", max_length=1000)


class PrivateOfferRespondRequest(BaseModel):
    action: Literal["accept", "reject", "withdraw"]
    note: str = Field(default="", max_length=1000)


class PrivateOfferOut(BaseModel):
    id: str
    lot_id: str
    lot_number: str
    lot_title: str
    lot_status: str
    lot_estimate_low_cents: int
    lot_estimate_high_cents: int
    lot_primary_image_url: Optional[str] = None
    buyer_id: str
    buyer_handle: str
    buyer_name: str
    consignor_id: str
    offer_cents: int
    counter_cents: Optional[int] = None
    status: str
    note: str
    expires_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

