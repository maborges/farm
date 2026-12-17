"""Persist idempotency key for item weighing events.

Revision ID: 20261218_compras_pesagem_ordem
Revises: 20261217_compras_item_prazo_entrega
"""
from alembic import op
import sqlalchemy as sa

revision = "20261218_compras_pesagem_ordem"
down_revision = "20261217_compras_item_prazo_entrega"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "compras_recebimentos_eventos",
        sa.Column("ordem_pesagem_id", sa.String(length=120), nullable=True),
    )
    op.execute(sa.text("""
        UPDATE compras_recebimentos_eventos
        SET ordem_pesagem_id = metadata_json->>'ordem_pesagem_id'
        WHERE tipo_evento = 'PESAGEM_VINCULADA'
          AND item_pedido_id IS NOT NULL
          AND metadata_json->>'ordem_pesagem_id' IS NOT NULL
    """))
    # Preserve historical events while assigning the persistent key only to
    # the earliest delivery for each order.
    op.execute(sa.text("""
        WITH ranked AS (
            SELECT id, row_number() OVER (
                PARTITION BY tenant_id, item_pedido_id, ordem_pesagem_id
                ORDER BY created_at, id
            ) AS rn
            FROM compras_recebimentos_eventos
            WHERE tipo_evento = 'PESAGEM_VINCULADA'
              AND item_pedido_id IS NOT NULL
              AND ordem_pesagem_id IS NOT NULL
        )
        UPDATE compras_recebimentos_eventos e
        SET ordem_pesagem_id = NULL
        FROM ranked r
        WHERE e.id = r.id AND r.rn > 1
    """))
    op.create_index(
        "uq_compras_receb_evento_pesagem_ordem",
        "compras_recebimentos_eventos",
        ["tenant_id", "item_pedido_id", "ordem_pesagem_id"],
        unique=True,
        postgresql_where=sa.text("ordem_pesagem_id IS NOT NULL AND item_pedido_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_compras_receb_evento_pesagem_ordem", table_name="compras_recebimentos_eventos")
    op.drop_column("compras_recebimentos_eventos", "ordem_pesagem_id")
