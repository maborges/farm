"""Renomeia colunas locais etapas/etapas_padrao para momentos/momentos_padrao nas tabelas Pondaxis.

Revision ID: 20261218_pondaxis_rename_etapas_momentos
Revises: 20261217_configuracao_pesagem_momentos
Create Date: 2026-12-18
"""

from alembic import op

revision = "20261218_pondaxis_rename_etapas_momentos"
down_revision = "20261217_configuracao_pesagem_momentos"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("pondaxis_campos_captura", "etapas_padrao", new_column_name="momentos_padrao")
    op.alter_column("pondaxis_estacoes_campos_captura", "etapas", new_column_name="momentos")
    op.alter_column("pondaxis_grupos_captura", "etapas_padrao", new_column_name="momentos_padrao")
    op.alter_column("pondaxis_grupos_campos_itens", "etapas", new_column_name="momentos")


def downgrade() -> None:
    op.alter_column("pondaxis_grupos_campos_itens", "momentos", new_column_name="etapas")
    op.alter_column("pondaxis_grupos_captura", "momentos_padrao", new_column_name="etapas_padrao")
    op.alter_column("pondaxis_estacoes_campos_captura", "momentos", new_column_name="etapas")
    op.alter_column("pondaxis_campos_captura", "momentos_padrao", new_column_name="etapas_padrao")
