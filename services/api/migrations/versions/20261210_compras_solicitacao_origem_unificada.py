"""Unify purchase request origin on compras_solicitacoes and drop compras_solicitacoes_contextos."""

from alembic import op
import sqlalchemy as sa


revision = "20261210_compras_solicitacao_origem_unificada"
down_revision = "20261209_compras_safra_cost_link"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "compras_solicitacoes",
        sa.Column("origem_tipo", sa.String(40), nullable=False, server_default="MANUAL"),
    )
    op.add_column(
        "compras_solicitacoes",
        sa.Column("origem_uuid", sa.Uuid(), nullable=True),
    )
    op.alter_column(
        "compras_solicitacoes",
        "status",
        existing_type=sa.String(20),
        type_=sa.String(30),
        existing_nullable=False,
    )

    op.execute("""
        UPDATE compras_solicitacoes
           SET origem_tipo = COALESCE(NULLIF(TRIM(origem), ''), 'MANUAL'),
               origem_uuid = CASE
                   WHEN origem_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   THEN origem_id::uuid
                   ELSE NULL
               END
    """)

    op.execute("""
        DO $$
        BEGIN
            IF to_regclass('public.compras_solicitacoes_contextos') IS NOT NULL THEN
                UPDATE compras_solicitacoes s
                   SET origem_tipo = CASE
                           WHEN c.contexto_tipo = 'SALDO_ESTOQUE' THEN 'REPOSICAO_ESTOQUE'
                           ELSE c.contexto_tipo
                       END,
                       origem_uuid = c.contexto_id
                  FROM compras_solicitacoes_contextos c
                 WHERE c.solicitacao_id = s.id
                   AND c.papel = 'ORIGEM';

                DROP TABLE IF EXISTS compras_solicitacoes_contextos;
            END IF;
        END $$;
    """)

    op.drop_column("compras_solicitacoes", "origem_id")
    op.drop_column("compras_solicitacoes", "origem")
    op.alter_column("compras_solicitacoes", "origem_uuid", new_column_name="origem_id")

    op.create_index("ix_compras_solicitacoes_origem_tipo", "compras_solicitacoes", ["origem_tipo"])
    op.create_index("ix_compras_solicitacoes_origem_id", "compras_solicitacoes", ["origem_id"])
    op.create_index(
        "ix_compras_solicitacoes_tenant_origem",
        "compras_solicitacoes",
        ["tenant_id", "origem_tipo", "origem_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_compras_solicitacoes_tenant_origem", table_name="compras_solicitacoes")
    op.drop_index("ix_compras_solicitacoes_origem_id", table_name="compras_solicitacoes")
    op.drop_index("ix_compras_solicitacoes_origem_tipo", table_name="compras_solicitacoes")

    op.add_column(
        "compras_solicitacoes",
        sa.Column("origem", sa.String(30), nullable=False, server_default="MANUAL"),
    )
    op.add_column(
        "compras_solicitacoes",
        sa.Column("origem_id_str", sa.String(50), nullable=True),
    )
    op.execute("""
        UPDATE compras_solicitacoes
           SET origem = LEFT(origem_tipo, 30),
               origem_id_str = origem_id::text
    """)
    op.drop_column("compras_solicitacoes", "origem_id")
    op.drop_column("compras_solicitacoes", "origem_tipo")
    op.alter_column("compras_solicitacoes", "origem_id_str", new_column_name="origem_id")
    op.alter_column(
        "compras_solicitacoes",
        "status",
        existing_type=sa.String(30),
        type_=sa.String(20),
        existing_nullable=False,
    )
