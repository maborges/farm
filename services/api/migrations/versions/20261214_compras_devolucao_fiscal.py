"""Adiciona campos fiscais para NF-e de devolução em compras_devolucoes.

Revision ID: 20261214_compras_devolucao_fiscal
Revises: 20261214_compras_previsao_entrega
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa


revision = "20261214_compras_devolucao_fiscal"
down_revision = "20261214_compras_previsao_entrega"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "compras_devolucoes",
        sa.Column("tipo_origem", sa.String(length=30), nullable=False, server_default="POS_ENTRADA"),
    )
    op.add_column(
        "compras_devolucoes",
        sa.Column("chave_nfe_origem", sa.String(length=60), nullable=True),
    )
    op.add_column(
        "compras_devolucoes",
        sa.Column("chave_nfe_devolucao", sa.String(length=60), nullable=True),
    )
    op.add_column(
        "compras_devolucoes",
        sa.Column("data_emissao_nf_devolucao", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("compras_devolucoes", "data_emissao_nf_devolucao")
    op.drop_column("compras_devolucoes", "chave_nfe_devolucao")
    op.drop_column("compras_devolucoes", "chave_nfe_origem")
    op.drop_column("compras_devolucoes", "tipo_origem")
