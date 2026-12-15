"""Adiciona grupos de campos de captura Pondaxis e associação N:N com produtos.

Revision ID: 20261214_pondaxis_grupos_produto
Revises: 20261214_pondaxis_campos_captura
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20261214_pondaxis_grupos_produto"
down_revision = "20261214_pondaxis_campos_captura"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "pondaxis_grupos_captura",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="NO ACTION"),
            nullable=False,
        ),
        sa.Column("pondaxis_id", sa.String(length=64), nullable=True),
        sa.Column("nome", sa.String(length=140), nullable=False),
        sa.Column("descricao", sa.String(length=255), nullable=True),
        sa.Column("etapas_padrao", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("direcoes_padrao", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="ATIVO"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("tenant_id", "nome", name="uq_pondaxis_grupos_captura_tenant_nome"),
    )
    op.create_index("ix_pondaxis_grupos_captura_tenant_id", "pondaxis_grupos_captura", ["tenant_id"])
    op.create_index("ix_pondaxis_grupos_captura_pondaxis_id", "pondaxis_grupos_captura", ["pondaxis_id"])
    op.create_index("ix_pondaxis_grupos_captura_tenant_status", "pondaxis_grupos_captura", ["tenant_id", "status"])

    op.create_table(
        "pondaxis_grupos_campos_itens",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="NO ACTION"),
            nullable=False,
        ),
        sa.Column(
            "grupo_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("pondaxis_grupos_captura.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "campo_captura_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("pondaxis_campos_captura.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("ordem", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("obrigatorio", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("etapas", sa.JSON(), nullable=True),
        sa.Column("direcoes", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("grupo_id", "campo_captura_id", name="uq_pondaxis_grupo_campo_item"),
    )
    op.create_index("ix_pondaxis_grupos_campos_itens_tenant_id", "pondaxis_grupos_campos_itens", ["tenant_id"])
    op.create_index(
        "ix_pondaxis_grupo_campo_itens_tenant_grupo",
        "pondaxis_grupos_campos_itens",
        ["tenant_id", "grupo_id"],
    )

    op.create_table(
        "pondaxis_produtos_grupos_captura",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="NO ACTION"),
            nullable=False,
        ),
        sa.Column(
            "produto_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cadastros_produtos.id", ondelete="CASCADE"),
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
            "produto_id",
            "grupo_id",
            name="uq_pondaxis_produto_grupo_captura",
        ),
    )
    op.create_index("ix_pondaxis_produtos_grupos_captura_tenant_id", "pondaxis_produtos_grupos_captura", ["tenant_id"])
    op.create_index(
        "ix_pondaxis_produto_grupos_tenant_produto",
        "pondaxis_produtos_grupos_captura",
        ["tenant_id", "produto_id"],
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        expr = "tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')"
        for tbl in (
            "pondaxis_grupos_captura",
            "pondaxis_grupos_campos_itens",
            "pondaxis_produtos_grupos_captura",
        ):
            op.execute(sa.text(f'ALTER TABLE "{tbl}" ENABLE ROW LEVEL SECURITY'))
            op.execute(sa.text(f'ALTER TABLE "{tbl}" FORCE ROW LEVEL SECURITY'))
            op.execute(sa.text(f'CREATE POLICY {tbl}_select ON "{tbl}" FOR SELECT USING ({expr})'))
            op.execute(sa.text(f'CREATE POLICY {tbl}_insert ON "{tbl}" FOR INSERT WITH CHECK ({expr})'))
            op.execute(sa.text(f'CREATE POLICY {tbl}_update ON "{tbl}" FOR UPDATE USING ({expr}) WITH CHECK ({expr})'))
            op.execute(sa.text(f'CREATE POLICY {tbl}_delete ON "{tbl}" FOR DELETE USING ({expr})'))


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for tbl in (
            "pondaxis_produtos_grupos_captura",
            "pondaxis_grupos_campos_itens",
            "pondaxis_grupos_captura",
        ):
            for action in ("delete", "update", "insert", "select"):
                op.execute(sa.text(f'DROP POLICY IF EXISTS {tbl}_{action} ON "{tbl}"'))

    op.drop_table("pondaxis_produtos_grupos_captura")
    op.drop_table("pondaxis_grupos_campos_itens")
    op.drop_table("pondaxis_grupos_captura")
