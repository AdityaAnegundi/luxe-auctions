"""Add double-entry escrow ledger, SHA-256 certificates, fulfillment tracker, buying power, and risk alerts.

Revision ID: 0003_fintech_certs_risk
Revises: 0002_lot_locations
Create Date: 2026-12-19 23:02:00
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "0003_fintech_certs_risk"
down_revision: Union[str, None] = "0002_lot_locations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(
            sa.Column(
                "credit_limit_cents",
                sa.BigInteger(),
                nullable=False,
                server_default="250000000",
            )
        )
        batch_op.add_column(sa.Column("credit_request_status", sa.String(length=24), nullable=True))
        batch_op.add_column(sa.Column("credit_request_cents", sa.BigInteger(), nullable=True))
        batch_op.create_check_constraint(
            "ck_users_credit_limit_non_negative", "credit_limit_cents >= 0"
        )

    with op.batch_alter_table("escrow_invoices") as batch_op:
        batch_op.add_column(
            sa.Column(
                "fulfillment_stage",
                sa.String(length=32),
                nullable=False,
                server_default="escrow_pending",
            )
        )
        batch_op.add_column(sa.Column("fulfillment_updated_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(
            sa.Column("fulfillment_notes", sa.Text(), nullable=False, server_default="")
        )
        batch_op.create_check_constraint(
            "ck_invoices_fulfillment_stage",
            "fulfillment_stage IN ('escrow_pending', 'escrow_funded', 'vault_inspection', 'delivered')",
        )

    op.create_table(
        "ledger_entries",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=True),
        sa.Column("bid_id", sa.String(length=36), nullable=True),
        sa.Column("entry_type", sa.String(length=32), nullable=False),
        sa.Column("direction", sa.String(length=10), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column("balance_after_cents", sa.BigInteger(), nullable=False),
        sa.Column("hold_total_after_cents", sa.BigInteger(), nullable=False),
        sa.Column("reference_code", sa.String(length=80), nullable=False),
        sa.Column("description", sa.String(length=280), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "entry_type IN ('deposit', 'hold', 'release', 'settlement', 'buyers_premium', 'credit_adjustment')",
            name="ck_ledger_entry_type",
        ),
        sa.CheckConstraint("direction IN ('credit', 'debit')", name="ck_ledger_direction"),
        sa.CheckConstraint("amount_cents > 0", name="ck_ledger_amount_positive"),
        sa.ForeignKeyConstraint(["bid_id"], ["bids.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_ledger_entries_created_at", "ledger_entries", ["created_at"])
    op.create_index("ix_ledger_entries_entry_type", "ledger_entries", ["entry_type"])
    op.create_index("ix_ledger_entries_lot_id", "ledger_entries", ["lot_id"])
    op.create_index("ix_ledger_entries_reference_code", "ledger_entries", ["reference_code"])
    op.create_index("ix_ledger_entries_user_id", "ledger_entries", ["user_id"])
    op.create_index("ix_ledger_user_lot", "ledger_entries", ["user_id", "lot_id", "entry_type"])

    op.create_table(
        "certificates",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("cert_hash", sa.String(length=64), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("invoice_id", sa.String(length=36), nullable=True),
        sa.Column("winner_id", sa.String(length=36), nullable=False),
        sa.Column("winner_handle", sa.String(length=40), nullable=False),
        sa.Column("lot_number", sa.String(length=32), nullable=False),
        sa.Column("lot_title", sa.String(length=200), nullable=False),
        sa.Column("maker", sa.String(length=140), nullable=False),
        sa.Column("vault_location", sa.String(length=160), nullable=False),
        sa.Column("authenticity_cert", sa.String(length=120), nullable=False),
        sa.Column("hammer_price_cents", sa.BigInteger(), nullable=False),
        sa.Column("buyers_premium_cents", sa.BigInteger(), nullable=False),
        sa.Column("total_cents", sa.BigInteger(), nullable=False),
        sa.Column("payload_json", sa.Text(), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["invoice_id"], ["escrow_invoices.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["winner_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("cert_hash"),
        sa.UniqueConstraint("lot_id"),
    )
    op.create_index("ix_certificates_cert_hash", "certificates", ["cert_hash"], unique=True)
    op.create_index("ix_certificates_winner_id", "certificates", ["winner_id"])

    op.create_table(
        "risk_alerts",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("lot_id", sa.String(length=36), nullable=False),
        sa.Column("bid_id", sa.String(length=36), nullable=True),
        sa.Column("bidder_id", sa.String(length=36), nullable=True),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("risk_score", sa.Integer(), nullable=False),
        sa.Column("rule_code", sa.String(length=48), nullable=False),
        sa.Column("summary", sa.String(length=240), nullable=False),
        sa.Column("details_json", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("reviewed_by_id", sa.String(length=36), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("severity IN ('low', 'medium', 'high')", name="ck_risk_severity"),
        sa.CheckConstraint("status IN ('open', 'approved', 'flagged')", name="ck_risk_status"),
        sa.CheckConstraint("risk_score >= 0 AND risk_score <= 100", name="ck_risk_score_bounds"),
        sa.ForeignKeyConstraint(["bid_id"], ["bids.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["bidder_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["lot_id"], ["lots.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reviewed_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_risk_alerts_bidder_id", "risk_alerts", ["bidder_id"])
    op.create_index("ix_risk_alerts_created_at", "risk_alerts", ["created_at"])
    op.create_index("ix_risk_alerts_lot_id", "risk_alerts", ["lot_id"])
    op.create_index("ix_risk_alerts_rule_code", "risk_alerts", ["rule_code"])
    op.create_index("ix_risk_alerts_severity", "risk_alerts", ["severity"])
    op.create_index("ix_risk_alerts_status", "risk_alerts", ["status"])


def downgrade() -> None:
    op.drop_table("risk_alerts")
    op.drop_table("certificates")
    op.drop_table("ledger_entries")

    with op.batch_alter_table("escrow_invoices") as batch_op:
        batch_op.drop_constraint("ck_invoices_fulfillment_stage", type_="check")
        batch_op.drop_column("fulfillment_notes")
        batch_op.drop_column("fulfillment_updated_at")
        batch_op.drop_column("fulfillment_stage")

    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_constraint("ck_users_credit_limit_non_negative", type_="check")
        batch_op.drop_column("credit_request_cents")
        batch_op.drop_column("credit_request_status")
        batch_op.drop_column("credit_limit_cents")
