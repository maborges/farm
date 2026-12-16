"""Adiciona o tipo de pesagem padrão aos grupos de captura.

Revision ID: 20261216_pondaxis_grupo_tipo_pesagem
Revises: 20261215_produto_passa_pela_balanca, 20261214_codigos_operacionais
Create Date: 2026-12-16
"""

import sqlalchemy as sa
from alembic import op

revision = "20261216_pondaxis_grupo_tipo_pesagem"
down_revision = ("20261215_produto_passa_pela_balanca", "20261214_codigos_operacionais")
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "pondaxis_grupos_captura",
        sa.Column("tipo_pesagem_padrao", sa.String(length=40), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("pondaxis_grupos_captura", "tipo_pesagem_padrao")
