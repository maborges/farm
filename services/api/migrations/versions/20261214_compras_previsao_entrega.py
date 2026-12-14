"""Adiciona data_previsao_entrega em compras_pedidos.

Revision ID: 20261214_compras_previsao_entrega
Revises: 20261213_compras_recebimento_eventos
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa


revision = "20261214_compras_previsao_entrega"
down_revision = "20261213_compras_recebimento_eventos"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "compras_pedidos",
        sa.Column("data_previsao_entrega", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("compras_pedidos", "data_previsao_entrega")
