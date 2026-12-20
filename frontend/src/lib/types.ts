export type UserRole = "bidder" | "consignor" | "admin";
export type LotCategory = "watches" | "cars" | "art" | "jewelry";
export type SalonWing =
  | "Horology Vault"
  | "Coachworks Pavilion"
  | "High Jewelry Salon"
  | "Fine Art Gallery";
export type VaultRegion = "Europe" | "North America" | "Middle East" | "Asia-Pacific";
export type LotStatus =
  | "draft"
  | "pending_review"
  | "approved"
  | "rejected"
  | "upcoming"
  | "live"
  | "closed"
  | "passed"
  | "sold";
export type ReserveStatus = "met" | "not_met" | "no_reserve";

export interface UserPublic {
  id: string;
  email: string;
  full_name: string;
  paddle_handle: string;
  role: UserRole;
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
}

export interface MeResponse extends UserPublic {
  unread_notifications: number;
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string | null;
  token_type: string;
  user: UserPublic;
}

export interface DemoAccount {
  email: string;
  password: string;
  full_name: string;
  paddle_handle: string;
  role: UserRole;
  label: string;
  description: string;
}

export interface LotImage {
  id: string;
  url: string;
  alt_text: string;
  is_primary: boolean;
  sort_order: number;
}

export interface ProvenanceEvent {
  id: string;
  year_label: string;
  title: string;
  location: string;
  details: string;
  sort_order: number;
}

export interface SpatialAnnotation {
  id: string;
  label: string;
  detail: string;
  part: string;
  position: [number, number, number];
}

export interface BidEntry {
  id: string;
  lot_id: string;
  sequence_no: number;
  amount_cents: number;
  bidder_handle: string;
  status: "accepted" | "auto_accepted" | "outbid_by_proxy" | "pending";
  is_auto: boolean;
  triggered_soft_close: boolean;
  is_mine: boolean;
  created_at: string;
}

export interface LotSummary {
  id: string;
  lot_number: string;
  title: string;
  subtitle: string;
  maker: string;
  year_label: string;
  category: LotCategory;
  status: LotStatus;
  condition_grade: string;
  estimate_low_cents: number;
  estimate_high_cents: number;
  starting_price_cents: number;
  current_price_cents: number;
  min_next_bid_cents: number;
  bid_count: number;
  reserve_status: ReserveStatus;
  high_bidder_handle: string | null;
  primary_image_url: string | null;
  model_variant: string;
  model_url: string | null;
  vault_region: string;
  vault_location: string;
  salon_wing: SalonWing;
  map_x: number;
  map_y: number;
  floor_x: number;
  floor_y: number;
  starts_at: string | null;
  ends_at: string | null;
  extension_count: number;
  is_featured: boolean;
  is_watched: boolean;
  you_are_leading: boolean;
}

export interface LotDetail extends LotSummary {
  description: string;
  authenticity_cert: string;
  inspector_name: string;
  condition_notes: string;
  consignor_handle: string;
  is_own_lot: boolean;
  original_ends_at: string | null;
  closed_at: string | null;
  winner_handle: string | null;
  you_won: boolean;
  buyers_premium_bps: number;
  my_proxy_max_cents: number | null;
  cert_hash?: string | null;
  model_palette: Record<string, string>;
  annotations: SpatialAnnotation[];
  images: LotImage[];
  provenance_events: ProvenanceEvent[];
  recent_bids: BidEntry[];
  server_now: string;
}

export interface LotAdmin extends LotDetail {
  reserve_price_cents: number | null;
  consignor_email: string | null;
  rejection_reason: string | null;
}

export interface CatalogListResponse {
  items: LotSummary[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
  server_now: string;
}

export interface PlaceBidResponse {
  outcome: "accepted" | "auto_accepted" | "outbid_by_proxy" | "proxy_updated";
  message: string;
  idempotent_replay: boolean;
  bid: BidEntry | null;
  current_price_cents: number;
  min_next_bid_cents: number;
  high_bidder_handle: string | null;
  you_are_leading: boolean;
  bid_count: number;
  reserve_status: ReserveStatus;
  my_proxy_max_cents: number | null;
  ends_at: string | null;
  extended: boolean;
  extension_count: number;
  server_now: string;
}

export interface BidderLotEntry {
  lot: LotSummary;
  my_highest_bid_cents: number;
  my_proxy_max_cents: number | null;
  position: "winning" | "outbid" | "won" | "lost";
}

export interface NotificationItem {
  id: string;
  lot_id: string | null;
  type: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface BuyersPremiumTier {
  label: string;
  rate_bps: number;
  taxable_cents: number;
  fee_cents: number;
}

export interface EscrowInvoice {
  id: string;
  invoice_number: string;
  lot_id: string;
  lot_number: string;
  lot_title: string;
  lot_image_url: string | null;
  hammer_price_cents: number;
  buyers_premium_cents: number;
  buyers_premium_breakdown?: BuyersPremiumTier[];
  insurance_shipping_cents: number;
  total_cents: number;
  wire_reference: string;
  status: "pending_escrow" | "paid_mock" | "released";
  fulfillment_stage: "escrow_pending" | "escrow_funded" | "vault_inspection" | "delivered";
  fulfillment_updated_at?: string | null;
  fulfillment_notes?: string;
  cert_hash?: string | null;
  issued_at: string;
  paid_at: string | null;
}

export interface LedgerEntry {
  id: string;
  lot_id: string | null;
  bid_id: string | null;
  entry_type: "deposit" | "hold" | "release" | "settlement" | "buyers_premium" | "credit_adjustment";
  direction: "credit" | "debit";
  amount_cents: number;
  balance_after_cents: number;
  hold_total_after_cents: number;
  reference_code: string;
  description: string;
  created_at: string;
}

export interface WalletSummary {
  credit_limit_cents: number;
  available_cents: number;
  held_cents: number;
  total_equity_cents: number;
  credit_request_status: string | null;
  credit_request_cents: number | null;
  entries: LedgerEntry[];
}

export interface RiskAlert {
  id: string;
  lot_id: string;
  lot_number: string | null;
  bid_id: string | null;
  bidder_handle: string | null;
  severity: "low" | "medium" | "high";
  risk_score: number;
  rule_code: string;
  summary: string;
  details: Record<string, unknown>;
  status: "open" | "approved" | "flagged";
  reviewed_at: string | null;
  created_at: string;
}

export interface CreditRequestItem {
  user_id: string;
  full_name: string;
  email: string;
  paddle_handle: string;
  current_limit_cents: number;
  requested_limit_cents: number;
}

export interface TelemetrySnapshot {
  uptime_seconds: number;
  requests_total: number;
  requests_4xx: number;
  requests_5xx: number;
  latency_ms: { p50: number; p95: number; p99: number; samples: number };
  bids: {
    accepted: number;
    conflicts: number;
    insufficient_power: number;
    lock_retries: number;
    conflict_rate: number;
  };
  websockets: {
    active_lot_rooms: number;
    lot_connections: number;
    catalog_connections: number;
    user_connections: number;
    total_connections: number;
  };
  ws_broadcasts: number;
  ws_last_fanout_ms: number;
  active_simulators: number;
  recent_requests: {
    request_id: string;
    method: string;
    path: string;
    status: number;
    duration_ms: number;
    ts: string;
  }[];
}

export interface CertificateVerification {
  cert_hash: string;
  recomputed_hash: string;
  verified: boolean;
  lot_id: string;
  lot_number: string;
  lot_title: string;
  maker: string;
  vault_location: string;
  authenticity_cert: string;
  winner_handle: string;
  hammer_price_cents: number;
  buyers_premium_cents: number;
  total_cents: number;
  invoice_number: string | null;
  invoice_status: string | null;
  fulfillment_stage: string | null;
  image_url: string | null;
  issued_at: string;
  payload: {
    subtitle?: string;
    year_label?: string;
    salon_wing?: string;
    vault_region?: string;
    condition_grade?: string;
    inspector_name?: string;
    insurance_shipping_cents?: number;
    buyers_premium_breakdown?: BuyersPremiumTier[];
    provenance?: { year_label: string; title: string; location: string; details: string }[];
  };
}

export interface ConsignorSummary {
  lots: LotAdmin[];
  total_lots: number;
  live_count: number;
  pending_count: number;
  gross_hammer_cents: number;
}

export interface AdminOverview {
  live_lots: number;
  upcoming_lots: number;
  closed_lots: number;
  pending_approvals: number;
  total_bids: number;
  active_bidders: number;
  live_volume_cents: number;
  closed_volume_cents: number;
  reserve_met_ratio: number;
  server_now: string;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_handle: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  ip_address: string | null;
  metadata: Record<string, unknown>;
  chain_seq?: number | null;
  prev_hash?: string | null;
  entry_hash?: string | null;
  created_at: string;
}

export interface AuditLogListResponse {
  items: AuditLogEntry[];
  total: number;
  page: number;
  page_size: number;
}

export interface AuditVerifyResult {
  valid: boolean;
  total_checked: number;
  first_broken_id: string | null;
  latest_hash: string;
}

export interface ValuationFactor {
  label: string;
  impact_pct: number;
  impact_cents: number;
  rationale: string;
}

export interface ComparableSale {
  id: string;
  category: string;
  title: string;
  house_name: string;
  sale_year: number;
  hammer_price_cents: number;
  condition_grade: string;
  provenance_tier: string;
  reference_code: string;
  relevance_score: number;
}

export interface ValuationReport {
  lot_id: string;
  lot_number: string;
  category: string;
  comp_median_cents: number;
  expected_low_cents: number;
  expected_mid_cents: number;
  expected_high_cents: number;
  confidence_score: number;
  factors: ValuationFactor[];
  comparables: ComparableSale[];
}

export type EveningSaleCallStage =
  | "on_the_block"
  | "going_once"
  | "going_twice"
  | "fair_warning"
  | "hammer_down"
  | "passed";

export interface EveningSaleSession {
  id: string;
  title: string;
  status: "idle" | "live" | "paused" | "ended";
  lot_queue: string[];
  current_index: number;
  call_stage: EveningSaleCallStage;
  started_at: string | null;
  updated_at: string;
}

export interface EveningSaleQueueItem {
  id: string;
  lot_number: string;
  title: string;
  maker: string;
  status: LotStatus;
  current_price_cents: number;
  estimate_low_cents: number;
  estimate_high_cents: number;
  primary_image_url: string | null;
  salon_wing: SalonWing;
  is_current: boolean;
}

export interface EveningSaleStageLot {
  id: string;
  lot_number: string;
  title: string;
  subtitle: string;
  maker: string;
  year_label: string;
  category: LotCategory;
  status: LotStatus;
  condition_grade: string;
  vault_region: VaultRegion;
  vault_location: string;
  salon_wing: SalonWing;
  estimate_low_cents: number;
  estimate_high_cents: number;
  starting_price_cents: number;
  current_price_cents: number;
  min_next_bid_cents: number;
  bid_count: number;
  reserve_status: ReserveStatus;
  high_bidder_handle: string | null;
  winner_handle?: string | null;
  primary_image_url: string | null;
  images: { url: string; alt_text: string }[];
  model_variant: string;
  model_url: string | null;
  model_palette: Record<string, string>;
  annotations: SpatialAnnotation[];
  starts_at: string | null;
  ends_at: string | null;
  extension_count: number;
}

export interface EveningSaleState {
  session: EveningSaleSession | null;
  active_lot: EveningSaleStageLot | null;
  queue_preview: EveningSaleQueueItem[];
  recent_events: {
    id: string;
    action: string;
    entity_id: string;
    metadata: Record<string, unknown>;
    created_at: string;
  }[];
  server_now: string;
}

export type PrivateOfferStatus =
  | "pending"
  | "countered"
  | "accepted"
  | "rejected"
  | "withdrawn";

export interface PrivateOffer {
  id: string;
  lot_id: string;
  lot_number: string;
  lot_title: string;
  lot_status: LotStatus;
  lot_estimate_low_cents: number;
  lot_estimate_high_cents: number;
  lot_primary_image_url: string | null;
  buyer_id: string;
  buyer_handle: string;
  buyer_name: string;
  consignor_id: string;
  offer_cents: number;
  counter_cents: number | null;
  status: PrivateOfferStatus;
  note: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WsEnvelope<T = Record<string, unknown>> {
  type: string;
  lot_id: string | null;
  server_now: string;
  payload: T;
}
