"""Associate purchase requests with origins and cost destinations."""

from alembic import op
import sqlalchemy as sa


revision = "20261209_compras_safra_cost_link"
down_revision = "20261124_demo_restrict_pessoas"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "compras_solicitacoes_contextos",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("solicitacao_id", sa.Uuid(), nullable=False),
        sa.Column("papel", sa.String(20), nullable=False),
        sa.Column("contexto_tipo", sa.String(40), nullable=False),
        sa.Column("contexto_id", sa.Uuid(), nullable=False),
        sa.Column("percentual", sa.Numeric(7, 4), nullable=True),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["solicitacao_id"], ["compras_solicitacoes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "solicitacao_id", "papel", "contexto_tipo", "contexto_id",
            name="uq_compras_solicitacao_contexto",
        ),
    )
    op.create_index("ix_compras_solicitacoes_contextos_tenant_id", "compras_solicitacoes_contextos", ["tenant_id"])
    op.create_index("ix_compras_solicitacoes_contextos_solicitacao_id", "compras_solicitacoes_contextos", ["solicitacao_id"])
    op.create_index("ix_compras_solicitacoes_contextos_contexto_id", "compras_solicitacoes_contextos", ["contexto_id"])

    # Preserva referências genéricas legadas; os ids não polimórficos válidos
    # viram uma associação de origem com o tipo antigo.
    op.execute("""
        INSERT INTO compras_solicitacoes_contextos
            (id, tenant_id, solicitacao_id, papel, contexto_tipo, contexto_id, percentual)
        SELECT gen_random_uuid(), s.tenant_id, s.id, 'DESTINO_CUSTO', 'SAFRA', p.safra_id, 100
          FROM compras_solicitacoes s
          JOIN planos_operacionais p ON s.origem_id = p.id::text
         WHERE s.origem = 'PLANO_OPERACIONAL' AND p.safra_id IS NOT NULL
        ON CONFLICT DO NOTHING
    """)
    # Origem legada da reposição é o id do saldo, não uma entidade UUID.
    op.execute("""
        INSERT INTO compras_solicitacoes_contextos
            (id, tenant_id, solicitacao_id, papel, contexto_tipo, contexto_id, percentual)
        SELECT gen_random_uuid(), s.tenant_id, s.id, 'ORIGEM', 'SALDO_ESTOQUE', se.id, NULL
          FROM compras_solicitacoes s
          JOIN estoque_saldos se ON s.origem_id = se.id::text
         WHERE s.origem = 'REPOSICAO_ESTOQUE'
        ON CONFLICT DO NOTHING
    """)
    op.execute("""
        INSERT INTO compras_solicitacoes_contextos
            (id, tenant_id, solicitacao_id, papel, contexto_tipo, contexto_id, percentual)
        SELECT gen_random_uuid(), s.tenant_id, s.id, 'ORIGEM', s.origem,
               s.origem_id::uuid, NULL
          FROM compras_solicitacoes s
         WHERE s.origem_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        ON CONFLICT DO NOTHING
    """)
    op.execute("""
        INSERT INTO compras_solicitacoes_contextos
            (id, tenant_id, solicitacao_id, papel, contexto_tipo, contexto_id, percentual)
        SELECT gen_random_uuid(), s.tenant_id, s.id, 'DESTINO_CUSTO', 'SAFRA', p.safra_id, 100
          FROM compras_solicitacoes s
          JOIN planos_operacionais_tarefas_insumos i ON s.origem_id = i.id::text
          JOIN planos_operacionais_tarefas t ON t.id = i.plano_operacional_tarefa_id
          JOIN planos_operacionais p ON p.id = t.plano_operacional_id
         WHERE s.origem = 'PLANO_OPERACIONAL' AND p.safra_id IS NOT NULL
        ON CONFLICT DO NOTHING
    """)


def downgrade() -> None:
    op.drop_index("ix_compras_solicitacoes_contextos_contexto_id", table_name="compras_solicitacoes_contextos")
    op.drop_index("ix_compras_solicitacoes_contextos_solicitacao_id", table_name="compras_solicitacoes_contextos")
    op.drop_index("ix_compras_solicitacoes_contextos_tenant_id", table_name="compras_solicitacoes_contextos")
    op.drop_table("compras_solicitacoes_contextos")
