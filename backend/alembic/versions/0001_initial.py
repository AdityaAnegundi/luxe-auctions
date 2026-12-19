"""Initial LuxeAuctions schema.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-19 16:00:00
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "0001_initial"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=140), nullable=False),
        sa.Column("paddle_handle", sa.String(length=40), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("is_demo", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("role IN ('bidder', 'consignor', 'admin')", name="ck_users_role"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
        sa.UniqueConstraint("paddle_handle"),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)
    op.create_index("ix_users_paddle_handle", "users", ["paddle_handle"], unique=True)

    op.create_table(
        "refresh_tokens",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("family_id", sa.String(length=36), nullable=False),
        sa.Column("jti", sa.String(length=64), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("replaced_by_jti", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("jti"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index("ix_refresh_tokens_family_id", "refresh_tokens", ["family_id"])
    op.create_index("ix_refresh_tokens_user_id", "refresh_tokens", ["user_id"])
    op.create_index("ix_refresh_user_family", "refresh_tokens", ["user_id", "family_id"])

    op.create_table(
        "lots",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("lot_number", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("subtitle", sa.String(length=240), nullable=False),
        sa.Column("maker", sa.String(length=140), nullable=False),
        sa.Column("year_label", sa.String(length=40), nullable=False),
        sa.Column("category", sa.String(length=24), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("condition_grade", sa.String(length=64), nullable=False),
        sa.Column("authenticity_cert", sa.String(length=120), nullable=False),
        sa.Column("inspector_name", sa.String(length=120), nullable=False),
        sa.Column("condition_notes", sa.Text(), nullable=False),
        sa.Column("model_variant", sa.String(length=64), nullable=False),
        sa.Column("model_url", sa.String(length=500), nullable=True),
        sa.Column("model_palette_json", sa.Text(), nullable=False),
        sa.Column("annotations_json", sa.Text(), nullable=False),
        sa.Column("consignor_id", sa.String(length=36), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("estimate_low_cents", sa.BigInteger(), nullable=False),
        sa.Column("estimate_high_cents", sa.BigInteger(), nullable=False),
        sa.Column("starting_price_cents", sa.BigInteger(), nullable=False),
        sa.Column("reserve_price_cents", sa.BigInteger(), nullable=True),
        sa.Column("current_price_cents", sa.BigInteger(), nullable=False),
        sa.Column("high_bidder_id", sa.String(length=36), nullable=True),
        sa.Column("winner_id", sa.String(length=36), nullable=True),
        sa.Column("winning_bid_id", sa.String(length=36), nullable=True),
        sa.Column("bid_count", sa.Integer(), nullable=False),
        sa.Column("reserve_met", sa.Boolean(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("original_ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("extension_count", sa.Integer(), nullable=False),
        sa.Column("is_featured", sa.Boolean(), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("category IN ('watches', 'cars', 'art', 'jewelry')", name="ck_lots_category"),
        sa.CheckConstraint(
            "status IN ('draft', 'pending_review', 'approved', 'rejected', 'upcoming', 'live', 'closed')",
            name="ck_lots_status",
        ),
        sa.CheckConstraint("starting_price_cents > 0", name="ck_lots_starting_positive"),
        sa.CheckConstraint("estimate_low_cents > 0", name="ck_lots_estimate_low_positive"),
        sa.CheckConstraint("estimate_high_cents >= estimate_low_cents", name="ck_lots_estimate_range"),
        sa.CheckConstraint("current_price_cents >= 0", name="ck_lots_current_non_negative"),
        sa.CheckConstraint("version >= 1", name="ck_lots_version_positive"),
        sa.ForeignKeyConstraint(["consignor_id"], ["users.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["high_bidder_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["winner_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("lot_number"),
    )
    op.create_index("ix_lots_category", "lots", ["category"])
    op.create_index("ix_lots_category_status", "lots", ["category", "status"])
    op.create_index("ix_lots_consignor_id", "lots", ["consignor_id"])
    op.create_index("ix_lots_current_price", "lots", ["current_price_cents"])
    op.create_index("ix_lots_lot_number", "lots", ["lot_number"], unique=True)
    op.create_index("ix_lots_status", "lots", ["status"])
    op.create_index("ix_lots_status_ends_at", "lots", ["status", "ends_at"])

    op.create_table(
        "lot_images",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("url", sa.String(length=500), nullable=False),
        sa.Column("alt_text", sa.String(length=240), nullable=False),
        sa.Column("is_primary", sa.Boolean(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_lot_images_lot_id", "lot_images", ["lot_id"])
    op.create_index("ix_lot_images_lot_sort", "lot_images", ["lot_id", "sort_order"])

    op.create_table(
        "provenance_events",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("year_label", sa.String(length=40), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("location", sa.String(length=140), nullable=False),
        sa.Column("details", sa.Text(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_provenance_events_lot_id", "provenance_events", ["lot_id"])

    op.create_table(
        "bids",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("bidder_id", sa.String(length=36), nullable=False),
        sa.Column("sequence_no", sa.Integer(), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("is_auto", sa.Boolean(), nullable=False),
        sa.Column("triggered_soft_close", sa.Boolean(), nullable=False),
        sa.Column("client_request_id", sa.String(length=80), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('accepted', 'auto_accepted', 'outbid_by_proxy')", name="ck_bids_status"),
        sa.CheckConstraint("amount_cents > 0", name="ck_bids_amount_positive"),
        sa.ForeignKeyConstraint(["bidder_id"], ["users.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("lot_id", "sequence_no", name="uq_bids_lot_sequence"),
    )
    op.create_index("ix_bids_bidder_id", "bids", ["bidder_id"])
    op.create_index("ix_bids_lot_created", "bids", ["lot_id", "created_at"])
    op.create_index("ix_bids_lot_id", "bids", ["lot_id"])
    op.create_index(
        "uq_bids_winning_amount",
        "bids",
        ["lot_id", "amount_cents"],
        unique=True,
        sqlite_where=sa.text("status IN ('accepted', 'auto_accepted')"),
        postgresql_where=sa.text("status IN ('accepted', 'auto_accepted')"),
    )
    op.create_index(
        "uq_bids_idempotency",
        "bids",
        ["lot_id", "bidder_id", "client_request_id"],
        unique=True,
        sqlite_where=sa.text("client_request_id IS NOT NULL"),
        postgresql_where=sa.text("client_request_id IS NOT NULL"),
    )

    op.create_table(
        "proxy_bids",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("bidder_id", sa.String(length=36), nullable=False),
        sa.Column("max_amount_cents", sa.BigInteger(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("max_amount_cents > 0", name="ck_proxy_max_positive"),
        sa.ForeignKeyConstraint(["bidder_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("lot_id", "bidder_id", name="uq_proxy_lot_bidder"),
    )
    op.create_index("ix_proxy_bids_bidder_id", "proxy_bids", ["bidder_id"])
    op.create_index("ix_proxy_bids_lot_id", "proxy_bids", ["lot_id"])
    op.create_index("ix_proxy_lookup", "proxy_bids", ["lot_id", "is_active", "max_amount_cents", "created_at"])

    op.create_table(
        "watchlist_items",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "lot_id", name="uq_watchlist_user_lot"),
    )
    op.create_index("ix_watchlist_items_lot_id", "watchlist_items", ["lot_id"])
    op.create_index("ix_watchlist_items_user_id", "watchlist_items", ["user_id"])

    op.create_table(
        "notifications",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=True),
        sa.Column("type", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("is_read", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_notifications_user_id", "notifications", ["user_id"])
    op.create_index("ix_notifications_user_read", "notifications", ["user_id", "is_read", "created_at"])

    op.create_table(
        "escrow_invoices",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("invoice_number", sa.String(length=48), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("buyer_id", sa.String(length=36), nullable=False),
        sa.Column("hammer_price_cents", sa.BigInteger(), nullable=False),
        sa.Column("buyers_premium_cents", sa.BigInteger(), nullable=False),
        sa.Column("insurance_shipping_cents", sa.BigInteger(), nullable=False),
        sa.Column("total_cents", sa.BigInteger(), nullable=False),
        sa.Column("wire_reference", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('pending_escrow', 'paid_mock', 'released')", name="ck_invoices_status"),
        sa.ForeignKeyConstraint(["buyer_id"], ["users.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("invoice_number"),
        sa.UniqueConstraint("lot_id"),
    )
    op.create_index("ix_escrow_invoices_buyer_id", "escrow_invoices", ["buyer_id"])

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("actor_id", sa.String(length=36), nullable=True),
        sa.Column("action", sa.String(length=80), nullable=False),
        sa.Column("entity_type", sa.String(length=48), nullable=False),
        sa.Column("entity_id", sa.String(length=64), nullable=False),
        sa.Column("ip_address", sa.String(length=64), nullable=True),
        sa.Column("metadata_json", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_audit_entity", "audit_logs", ["entity_type", "entity_id"])
    op.create_index("ix_audit_logs_action", "audit_logs", ["action"])
    op.create_index("ix_audit_logs_actor_id", "audit_logs", ["actor_id"])
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])
    op.create_index("ix_audit_logs_entity_id", "audit_logs", ["entity_id"])
    op.create_index("ix_audit_logs_entity_type", "audit_logs", ["entity_type"])


def downgrade() -> None:
    op.drop_table("audit_logs")
    op.drop_table("escrow_invoices")
    op.drop_table("notifications")
    op.drop_table("watchlist_items")
    op.drop_table("proxy_bids")
    op.drop_table("bids")
    op.drop_table("provenance_events")
    op.drop_table("lot_images")
    op.drop_table("lots")
    op.drop_table("refresh_tokens")
    op.drop_table("users")
