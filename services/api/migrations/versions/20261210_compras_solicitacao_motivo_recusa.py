"""Add motivo_recusa column to compras_solicitacoes."""

from alembic import op
import sqlalchemy as sa


revision = "20261210_compras_solicitacao_motivo_recusa"
down_revision = "20261210_compras_solicitacao_origem_unificada"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "compras_solicitacoes",
        sa.Column("motivo_recusa", sa.String(500), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("compras_solicitacoes", "motivo_recusa")
