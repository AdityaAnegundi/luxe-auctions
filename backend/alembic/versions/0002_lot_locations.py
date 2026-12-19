"""Add vault location and floorplan coordinate fields to lots.

Revision ID: 0002_lot_locations
Revises: 0001_initial
Create Date: 2026-12-19 22:35:00
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "0002_lot_locations"
down_revision: Union[str, None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("lots") as batch_op:
        batch_op.add_column(
            sa.Column("vault_region", sa.String(length=64), nullable=False, server_default="Europe")
        )
        batch_op.add_column(
            sa.Column(
                "vault_location",
                sa.String(length=160),
                nullable=False,
                server_default="Geneva Rue du Rhône Vault",
            )
        )
        batch_op.add_column(
            sa.Column(
                "salon_wing",
                sa.String(length=64),
                nullable=False,
                server_default="Horology Vault",
            )
        )
        batch_op.add_column(sa.Column("map_x", sa.Float(), nullable=False, server_default="49.6"))
        batch_op.add_column(sa.Column("map_y", sa.Float(), nullable=False, server_default="22.2"))
        batch_op.add_column(sa.Column("floor_x", sa.Float(), nullable=False, server_default="24.0"))
        batch_op.add_column(sa.Column("floor_y", sa.Float(), nullable=False, server_default="24.0"))
        batch_op.create_check_constraint(
            "ck_lots_salon_wing",
            "salon_wing IN ('Horology Vault', 'Coachworks Pavilion', 'High Jewelry Salon', 'Fine Art Gallery')",
        )
        batch_op.create_check_constraint("ck_lots_map_x_range", "map_x >= 0 AND map_x <= 100")
        batch_op.create_check_constraint("ck_lots_map_y_range", "map_y >= 0 AND map_y <= 100")
        batch_op.create_check_constraint("ck_lots_floor_x_range", "floor_x >= 0 AND floor_x <= 100")
        batch_op.create_check_constraint("ck_lots_floor_y_range", "floor_y >= 0 AND floor_y <= 100")
        batch_op.create_index("ix_lots_vault_region", ["vault_region"])
        batch_op.create_index("ix_lots_salon_wing", ["salon_wing"])
        batch_op.create_index("ix_lots_region_wing", ["vault_region", "salon_wing"])


def downgrade() -> None:
    with op.batch_alter_table("lots") as batch_op:
        batch_op.drop_index("ix_lots_region_wing")
        batch_op.drop_index("ix_lots_salon_wing")
        batch_op.drop_index("ix_lots_vault_region")
        batch_op.drop_constraint("ck_lots_floor_y_range", type_="check")
        batch_op.drop_constraint("ck_lots_floor_x_range", type_="check")
        batch_op.drop_constraint("ck_lots_map_y_range", type_="check")
        batch_op.drop_constraint("ck_lots_map_x_range", type_="check")
        batch_op.drop_constraint("ck_lots_salon_wing", type_="check")
        batch_op.drop_column("floor_y")
        batch_op.drop_column("floor_x")
        batch_op.drop_column("map_y")
        batch_op.drop_column("map_x")
        batch_op.drop_column("salon_wing")
        batch_op.drop_column("vault_location")
        batch_op.drop_column("vault_region")
