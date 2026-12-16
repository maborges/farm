"""Adiciona flag passa_pela_balanca em cadastros_produtos.

Revision ID: 20261215_produto_passa_pela_balanca
Revises: 20261215_pondaxis_classificacao_ativo_commodity
Create Date: 2026-12-15
"""

from alembic import op
import sqlalchemy as sa


revision = "20261215_produto_passa_pela_balanca"
down_revision = "20261215_pondaxis_classificacao_ativo_commodity"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "cadastros_produtos",
        sa.Column("passa_pela_balanca", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("cadastros_produtos", "passa_pela_balanca")
