"""Add Evening Sale sessions, comparable sales, private offers, expanded lot statuses, and audit hash-chain.

Revision ID: 0005_evening_sale_valuation_treaty_chain
Revises: 0004_webhooks_and_mfa
Create Date: 2026-12-19 23:30:00
"""

from typing import Sequence, Union

import sqlalchemy as sa
from backend.audit import GENESIS_HASH, compute_audit_entry_hash

from alembic import op

revision: str = "0005_evening_sale_valuation_treaty_chain"
down_revision: Union[str, None] = "0004_webhooks_and_mfa"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("lots") as batch_op:
        batch_op.drop_constraint("ck_lots_status", type_="check")
        batch_op.create_check_constraint(
            "ck_lots_status",
            "status IN ('draft', 'pending_review', 'approved', 'rejected', 'upcoming', 'live', 'closed', 'passed', 'sold')",
        )

    with op.batch_alter_table("audit_logs") as batch_op:
        batch_op.add_column(
            sa.Column("chain_seq", sa.Integer(), nullable=False, server_default="1")
        )
        batch_op.add_column(
            sa.Column("prev_hash", sa.String(length=64), nullable=False, server_default=GENESIS_HASH)
        )
        batch_op.add_column(
            sa.Column("entry_hash", sa.String(length=64), nullable=False, server_default="")
        )
        batch_op.create_index("ix_audit_logs_chain_seq", ["chain_seq"])
        batch_op.create_index("ix_audit_logs_entry_hash", ["entry_hash"])

    # Safe backfill for any existing audit_logs rows
    conn = op.get_bind()
    rows = conn.execute(
        sa.text(
            "SELECT id, actor_id, action, entity_type, entity_id, metadata_json, created_at "
            "FROM audit_logs ORDER BY created_at ASC, id ASC"
        )
    ).mappings().all()
    prev_hash = GENESIS_HASH
    for idx, row in enumerate(rows, start=1):
        entry_hash = compute_audit_entry_hash(
            prev_hash=prev_hash,
            chain_seq=idx,
            actor_id=row["actor_id"],
            action=row["action"],
            entity_type=row["entity_type"],
            entity_id=row["entity_id"],
            metadata_json=row["metadata_json"],
            created_at=row["created_at"],
        )
        conn.execute(
            sa.text(
                "UPDATE audit_logs SET chain_seq = :seq, prev_hash = :prev, entry_hash = :eh "
                "WHERE id = :row_id"
            ),
            {"seq": idx, "prev": prev_hash, "eh": entry_hash, "row_id": row["id"]},
        )
        prev_hash = entry_hash

    op.create_table(
        "evening_sale_sessions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("lot_queue_json", sa.Text(), nullable=False),
        sa.Column("current_index", sa.Integer(), nullable=False),
        sa.Column("call_stage", sa.String(length=24), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('idle', 'live', 'paused', 'ended')",
            name="ck_evening_sale_status",
        ),
        sa.CheckConstraint(
            "call_stage IN ('on_the_block', 'going_once', 'going_twice', 'fair_warning', 'hammer_down', 'passed')",
            name="ck_evening_sale_call_stage",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_evening_sale_sessions_status", "evening_sale_sessions", ["status"])

    op.create_table(
        "comparable_sales",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("house_name", sa.String(length=120), nullable=False),
        sa.Column("sale_year", sa.Integer(), nullable=False),
        sa.Column("hammer_price_cents", sa.BigInteger(), nullable=False),
        sa.Column("condition_grade", sa.String(length=64), nullable=False),
        sa.Column("provenance_tier", sa.String(length=32), nullable=False),
        sa.Column("reference_code", sa.String(length=64), nullable=False),
        sa.CheckConstraint("hammer_price_cents > 0", name="ck_comparable_sales_price_positive"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_comparable_sales_category", "comparable_sales", ["category"])
    op.create_index("ix_comparable_sales_sale_year", "comparable_sales", ["sale_year"])
    op.create_index("ix_comparable_sales_reference_code", "comparable_sales", ["reference_code"])

    op.create_table(
        "private_offers",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("buyer_id", sa.String(length=36), nullable=False),
        sa.Column("offer_cents", sa.BigInteger(), nullable=False),
        sa.Column("counter_cents", sa.BigInteger(), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("offer_cents > 0", name="ck_private_offers_amount_positive"),
        sa.CheckConstraint(
            "status IN ('pending', 'countered', 'accepted', 'rejected', 'withdrawn')",
            name="ck_private_offers_status",
        ),
        sa.ForeignKeyConstraint(["buyer_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_private_offers_buyer_id", "private_offers", ["buyer_id"])
    op.create_index("ix_private_offers_created_at", "private_offers", ["created_at"])
    op.create_index("ix_private_offers_lot_id", "private_offers", ["lot_id"])
    op.create_index("ix_private_offers_lot_status", "private_offers", ["lot_id", "status"])
    op.create_index("ix_private_offers_status", "private_offers", ["status"])


def downgrade() -> None:
    op.drop_table("private_offers")
    op.drop_table("comparable_sales")
    op.drop_table("evening_sale_sessions")

    with op.batch_alter_table("audit_logs") as batch_op:
        batch_op.drop_index("ix_audit_logs_entry_hash")
        batch_op.drop_index("ix_audit_logs_chain_seq")
        batch_op.drop_column("entry_hash")
        batch_op.drop_column("prev_hash")
        batch_op.drop_column("chain_seq")

    with op.batch_alter_table("lots") as batch_op:
        batch_op.drop_constraint("ck_lots_status", type_="check")
        batch_op.create_check_constraint(
            "ck_lots_status",
            "status IN ('draft', 'pending_review', 'approved', 'rejected', 'upcoming', 'live', 'closed')",
        )
