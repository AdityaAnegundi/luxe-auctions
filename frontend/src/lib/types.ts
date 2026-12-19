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
  | "closed";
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

export interface EscrowInvoice {
  id: string;
  invoice_number: string;
  lot_id: string;
  lot_number: string;
  lot_title: string;
  lot_image_url: string | null;
  hammer_price_cents: number;
  buyers_premium_cents: number;
  insurance_shipping_cents: number;
  total_cents: number;
  wire_reference: string;
  status: "pending_escrow" | "paid_mock" | "released";
  issued_at: string;
  paid_at: string | null;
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
  created_at: string;
}

export interface AuditLogListResponse {
  items: AuditLogEntry[];
  total: number;
  page: number;
  page_size: number;
}

export interface WsEnvelope<T = Record<string, unknown>> {
  type: string;
  lot_id: string | null;
  server_now: string;
  payload: T;
}
