"""Adiciona catálogo de campos de captura Pondaxis, associação por estação e campos de classificação no recebimento.

Revision ID: 20261214_pondaxis_campos_captura
Revises: 20261214_compras_devolucao_fiscal
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20261214_pondaxis_campos_captura"
down_revision = "20261214_compras_devolucao_fiscal"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "pondaxis_campos_captura",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="NO ACTION"),
            nullable=False,
        ),
        sa.Column("pondaxis_id", sa.String(length=64), nullable=True),
        sa.Column("chave", sa.String(length=120), nullable=False),
        sa.Column("rotulo", sa.String(length=160), nullable=False),
        sa.Column("tipo", sa.String(length=20), nullable=False),
        sa.Column("opcoes", sa.JSON(), nullable=True),
        sa.Column("unidade", sa.String(length=30), nullable=True),
        sa.Column("valor_padrao", sa.String(length=255), nullable=True),
        sa.Column("obrigatorio_padrao", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("etapas_padrao", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("direcoes_padrao", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="ATIVO"),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("tenant_id", "chave", name="uq_pondaxis_campos_captura_tenant_chave"),
    )
    op.create_index("ix_pondaxis_campos_captura_tenant_id", "pondaxis_campos_captura", ["tenant_id"])
    op.create_index("ix_pondaxis_campos_captura_pondaxis_id", "pondaxis_campos_captura", ["pondaxis_id"])
    op.create_index("ix_pondaxis_campos_captura_tenant_status", "pondaxis_campos_captura", ["tenant_id", "status"])

    op.create_table(
        "pondaxis_estacoes_campos_captura",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="NO ACTION"),
            nullable=False,
        ),
        sa.Column("station_id", sa.String(length=120), nullable=False),
        sa.Column(
            "campo_captura_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("pondaxis_campos_captura.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("ordem", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("obrigatorio", sa.Boolean(), nullable=True),
        sa.Column("etapas", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint(
            "tenant_id",
            "station_id",
            "campo_captura_id",
            name="uq_pondaxis_estacao_campo_captura",
        ),
    )
    op.create_index(
        "ix_pondaxis_estacoes_campos_captura_tenant_id",
        "pondaxis_estacoes_campos_captura",
        ["tenant_id"],
    )
    op.create_index(
        "ix_pondaxis_estacoes_campos_captura_station_id",
        "pondaxis_estacoes_campos_captura",
        ["station_id"],
    )
    op.create_index(
        "ix_pondaxis_estacao_campos_tenant_station",
        "pondaxis_estacoes_campos_captura",
        ["tenant_id", "station_id"],
    )

    for table_name in ("compras_pedidos", "compras_itens_pedido"):
        op.add_column(table_name, sa.Column("desconto_classificacao_kg", sa.Numeric(12, 3), nullable=True))
        op.add_column(table_name, sa.Column("peso_liquido_classificado_kg", sa.Numeric(12, 3), nullable=True))
        op.add_column(table_name, sa.Column("dados_captura_json", sa.JSON(), nullable=True))

    op.add_column("romaneios_colheita", sa.Column("dados_captura_json", sa.JSON(), nullable=True))

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        expr = "tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')"
        for tbl in ("pondaxis_campos_captura", "pondaxis_estacoes_campos_captura"):
            op.execute(sa.text(f'ALTER TABLE "{tbl}" ENABLE ROW LEVEL SECURITY'))
            op.execute(sa.text(f'ALTER TABLE "{tbl}" FORCE ROW LEVEL SECURITY'))
            op.execute(sa.text(f'CREATE POLICY {tbl}_select ON "{tbl}" FOR SELECT USING ({expr})'))
            op.execute(sa.text(f'CREATE POLICY {tbl}_insert ON "{tbl}" FOR INSERT WITH CHECK ({expr})'))
            op.execute(sa.text(f'CREATE POLICY {tbl}_update ON "{tbl}" FOR UPDATE USING ({expr}) WITH CHECK ({expr})'))
            op.execute(sa.text(f'CREATE POLICY {tbl}_delete ON "{tbl}" FOR DELETE USING ({expr})'))


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for tbl in ("pondaxis_estacoes_campos_captura", "pondaxis_campos_captura"):
            for action in ("delete", "update", "insert", "select"):
                op.execute(sa.text(f'DROP POLICY IF EXISTS {tbl}_{action} ON "{tbl}"'))

    op.drop_column("romaneios_colheita", "dados_captura_json")
    for table_name in ("compras_itens_pedido", "compras_pedidos"):
        op.drop_column(table_name, "dados_captura_json")
        op.drop_column(table_name, "peso_liquido_classificado_kg")
        op.drop_column(table_name, "desconto_classificacao_kg")

    op.drop_table("pondaxis_estacoes_campos_captura")
    op.drop_table("pondaxis_campos_captura")
