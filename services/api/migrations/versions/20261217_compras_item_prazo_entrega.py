"""Adiciona prazo_entrega_dias em compras_cotacoes_itens e compras_itens_pedido.

Revision ID: 20261217_compras_item_prazo_entrega
Revises: 20261217_configuracao_pesagem_momentos
Create Date: 2026-12-17
"""

from alembic import op
import sqlalchemy as sa


revision = "20261217_compras_item_prazo_entrega"
down_revision = "20261217_configuracao_pesagem_momentos"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("compras_cotacoes_itens", sa.Column("prazo_entrega_dias", sa.Integer(), nullable=True))
    op.add_column("compras_itens_pedido", sa.Column("prazo_entrega_dias", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("compras_itens_pedido", "prazo_entrega_dias")
    op.drop_column("compras_cotacoes_itens", "prazo_entrega_dias")
