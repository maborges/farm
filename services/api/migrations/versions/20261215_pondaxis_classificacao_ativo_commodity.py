"""Adiciona classificacao_papel em campos, ativo por item de grupo e grupos por commodity.

Revision ID: 20261215_pondaxis_classificacao_ativo_commodity
Revises: 20261214_pondaxis_grupos_produto
Create Date: 2026-12-15
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20261215_pondaxis_classificacao_ativo_commodity"
down_revision = "20261214_pondaxis_grupos_produto"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "pondaxis_campos_captura",
        sa.Column("classificacao_papel", sa.String(length=20), nullable=False, server_default="NENHUM"),
    )
    op.add_column(
        "pondaxis_grupos_campos_itens",
        sa.Column("ativo", sa.Boolean(), nullable=False, server_default=sa.true()),
    )

    op.create_table(
        "pondaxis_commodities_grupos_captura",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="NO ACTION"),
            nullable=False,
        ),
        sa.Column(
            "commodity_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cadastros_commodities.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "grupo_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("pondaxis_grupos_captura.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("ordem", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint(
            "tenant_id",
            "commodity_id",
            "grupo_id",
            name="uq_pondaxis_commodity_grupo_captura",
        ),
    )
    op.create_index(
        "ix_pondaxis_commodities_grupos_captura_tenant_id",
        "pondaxis_commodities_grupos_captura",
        ["tenant_id"],
    )
    op.create_index(
        "ix_pondaxis_commodity_grupos_tenant_commodity",
        "pondaxis_commodities_grupos_captura",
        ["tenant_id", "commodity_id"],
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        expr = "tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')"
        tbl = "pondaxis_commodities_grupos_captura"
        op.execute(sa.text(f'ALTER TABLE "{tbl}" ENABLE ROW LEVEL SECURITY'))
        op.execute(sa.text(f'ALTER TABLE "{tbl}" FORCE ROW LEVEL SECURITY'))
        op.execute(sa.text(f'CREATE POLICY {tbl}_select ON "{tbl}" FOR SELECT USING ({expr})'))
        op.execute(sa.text(f'CREATE POLICY {tbl}_insert ON "{tbl}" FOR INSERT WITH CHECK ({expr})'))
        op.execute(sa.text(f'CREATE POLICY {tbl}_update ON "{tbl}" FOR UPDATE USING ({expr}) WITH CHECK ({expr})'))
        op.execute(sa.text(f'CREATE POLICY {tbl}_delete ON "{tbl}" FOR DELETE USING ({expr})'))


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        tbl = "pondaxis_commodities_grupos_captura"
        for action in ("delete", "update", "insert", "select"):
            op.execute(sa.text(f'DROP POLICY IF EXISTS {tbl}_{action} ON "{tbl}"'))

    op.drop_table("pondaxis_commodities_grupos_captura")
    op.drop_column("pondaxis_grupos_campos_itens", "ativo")
    op.drop_column("pondaxis_campos_captura", "classificacao_papel")
