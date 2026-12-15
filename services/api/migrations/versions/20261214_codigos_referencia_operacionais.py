"""Enable tenant scoped reference codes for fleet and harvest records.

Revision ID: 20261214_codigos_operacionais
Revises: 20261214_pondaxis_grupos_produto
"""
from alembic import op
import sqlalchemy as sa


revision = "20261214_codigos_operacionais"
down_revision = "20261214_pondaxis_grupos_produto"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("operacoes_agricolas", sa.Column("codigo_referencia", sa.String(length=20), nullable=True))
    op.create_index("ix_operacoes_agricolas_codigo_referencia", "operacoes_agricolas", ["codigo_referencia"])
    op.create_index(
        "uq_operacoes_agricolas_tenant_codigo_ref",
        "operacoes_agricolas",
        ["tenant_id", "codigo_referencia"],
        unique=True,
    )
    op.add_column("pec_manejos_lote", sa.Column("codigo_referencia", sa.String(length=20), nullable=True))
    op.create_index("ix_pec_manejos_lote_codigo_referencia", "pec_manejos_lote", ["codigo_referencia"])
    op.create_index(
        "uq_pec_manejos_lote_tenant_codigo_ref",
        "pec_manejos_lote",
        ["tenant_id", "codigo_referencia"],
        unique=True,
    )
    op.drop_index("ix_frota_ordens_servico_numero_os", table_name="frota_ordens_servico")
    op.create_index(
        "ix_frota_ordens_servico_numero_os",
        "frota_ordens_servico",
        ["numero_os"],
        unique=False,
    )
    op.create_unique_constraint(
        "uq_frota_os_tenant_numero",
        "frota_ordens_servico",
        ["tenant_id", "numero_os"],
    )


def downgrade() -> None:
    op.drop_constraint("uq_frota_os_tenant_numero", "frota_ordens_servico", type_="unique")
    op.drop_index("ix_frota_ordens_servico_numero_os", table_name="frota_ordens_servico")
    op.create_index(
        "ix_frota_ordens_servico_numero_os",
        "frota_ordens_servico",
        ["numero_os"],
        unique=True,
    )
    op.drop_index("uq_pec_manejos_lote_tenant_codigo_ref", table_name="pec_manejos_lote")
    op.drop_index("ix_pec_manejos_lote_codigo_referencia", table_name="pec_manejos_lote")
    op.drop_column("pec_manejos_lote", "codigo_referencia")
    op.drop_index("uq_operacoes_agricolas_tenant_codigo_ref", table_name="operacoes_agricolas")
    op.drop_index("ix_operacoes_agricolas_codigo_referencia", table_name="operacoes_agricolas")
    op.drop_column("operacoes_agricolas", "codigo_referencia")
