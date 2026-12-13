"""Adiciona campos de pesagem por item em compras_itens_pedido.

Revision ID: 20261213_compras_item_pesagem
Revises: 20261210_compras_solicitacao_motivo_recusa
Create Date: 2026-12-13
"""

from alembic import op
import sqlalchemy as sa


revision = "20261213_compras_item_pesagem"
down_revision = "20261210_compras_solicitacao_motivo_recusa"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "compras_itens_pedido",
        sa.Column("requer_pesagem", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "compras_itens_pedido",
        sa.Column("peso_bruto_kg", sa.Numeric(12, 3), nullable=True),
    )
    op.add_column(
        "compras_itens_pedido",
        sa.Column("peso_tara_kg", sa.Numeric(12, 3), nullable=True),
    )
    op.add_column(
        "compras_itens_pedido",
        sa.Column("peso_liquido_kg", sa.Numeric(12, 3), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("compras_itens_pedido", "peso_liquido_kg")
    op.drop_column("compras_itens_pedido", "peso_tara_kg")
    op.drop_column("compras_itens_pedido", "peso_bruto_kg")
    op.drop_column("compras_itens_pedido", "requer_pesagem")
