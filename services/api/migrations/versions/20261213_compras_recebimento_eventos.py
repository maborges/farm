"""Adiciona suporte a eventos de recebimento, conferência de expedição, recusa e fechamento fiscal.

Revision ID: 20261213_compras_recebimento_eventos
Revises: 20261213_compras_item_pesagem
Create Date: 2026-12-13
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20261213_compras_recebimento_eventos"
down_revision = "20261213_compras_item_pesagem"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "compras_itens_pedido",
        sa.Column("quantidade_recusada", sa.Float(), nullable=False, server_default="0"),
    )
    op.add_column(
        "compras_recebimentos",
        sa.Column(
            "status_conferencia",
            sa.String(length=30),
            nullable=False,
            server_default="AGUARDANDO_FECHAMENTO",
        ),
    )
    op.add_column(
        "compras_recebimentos",
        sa.Column(
            "fechado_fiscal_por_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("usuarios.id"),
            nullable=True,
        ),
    )
    op.add_column(
        "compras_recebimentos",
        sa.Column("fechado_fiscal_em", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "compras_recebimentos",
        sa.Column("divergencia_justificativa", sa.String(length=500), nullable=True),
    )

    op.create_table(
        "compras_recebimentos_eventos",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "pedido_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("compras_pedidos.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "recebimento_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("compras_recebimentos.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "item_pedido_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("compras_itens_pedido.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "devolucao_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("compras_devolucoes.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("tipo_evento", sa.String(length=40), nullable=False, index=True),
        sa.Column("quantidade", sa.Float(), nullable=True),
        sa.Column("motivo", sa.String(length=100), nullable=True),
        sa.Column("observacao", sa.String(length=500), nullable=True),
        sa.Column("metadata_json", sa.JSON(), nullable=True),
        sa.Column(
            "usuario_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("usuarios.id"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute(sa.text('ALTER TABLE "compras_recebimentos_eventos" ENABLE ROW LEVEL SECURITY'))
        op.execute(sa.text('ALTER TABLE "compras_recebimentos_eventos" FORCE ROW LEVEL SECURITY'))
        expr = "tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')"
        op.execute(
            sa.text(
                f'CREATE POLICY compras_rec_evento_select ON "compras_recebimentos_eventos" '
                f"FOR SELECT USING ({expr})"
            )
        )
        op.execute(
            sa.text(
                f'CREATE POLICY compras_rec_evento_insert ON "compras_recebimentos_eventos" '
                f"FOR INSERT WITH CHECK ({expr})"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute(sa.text('DROP POLICY IF EXISTS compras_rec_evento_insert ON "compras_recebimentos_eventos"'))
        op.execute(sa.text('DROP POLICY IF EXISTS compras_rec_evento_select ON "compras_recebimentos_eventos"'))
    op.drop_table("compras_recebimentos_eventos")
    op.drop_column("compras_recebimentos", "divergencia_justificativa")
    op.drop_column("compras_recebimentos", "fechado_fiscal_em")
    op.drop_column("compras_recebimentos", "fechado_fiscal_por_id")
    op.drop_column("compras_recebimentos", "status_conferencia")
    op.drop_column("compras_itens_pedido", "quantidade_recusada")
