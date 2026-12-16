"""Cria pondaxis_configuracoes_pesagem, converte etapas para momentos e remove tipo_pesagem_padrao de grupos.

Revision ID: 20261217_configuracao_pesagem_momentos
Revises: 20261216_pondaxis_grupo_tipo_pesagem
Create Date: 2026-12-17
"""

import json
import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261217_configuracao_pesagem_momentos"
down_revision = "20261216_pondaxis_grupo_tipo_pesagem"
branch_labels = None
depends_on = None


_ETAPA_PARA_MOMENTO = {
    "ABERTURA": "ABERTURA",
    "CHEGADA": "ABERTURA",
    "PRE_OPERACAO": "ABERTURA",
    "INTERMEDIARIA": "INTERMEDIARIA",
    "FECHAMENTO": "FECHAMENTO",
    "POS_DESCARGA": "FECHAMENTO",
    "SAIDA": "FECHAMENTO",
    "POS_OPERACAO": "FECHAMENTO",
}


def _converter_etapas_para_momentos(raw_value) -> list[str]:
    if raw_value is None:
        return []
    if isinstance(raw_value, str):
        try:
            raw_list = json.loads(raw_value)
        except Exception:
            return []
    elif isinstance(raw_value, list):
        raw_list = raw_value
    else:
        return []
    momentos: list[str] = []
    for item in raw_list:
        m = _ETAPA_PARA_MOMENTO.get(str(item).upper())
        if m and m not in momentos:
            momentos.append(m)
    return momentos


def upgrade() -> None:
    op.create_table(
        "pondaxis_configuracoes_pesagem",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tenants.id", ondelete="NO ACTION"),
            nullable=False,
        ),
        sa.Column("alvo_tipo", sa.String(length=20), nullable=False),
        sa.Column("alvo_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("passa_pela_balanca", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("subject_type_padrao", sa.String(length=20), nullable=True),
        sa.Column("tipo_pesagem_entrada", sa.String(length=40), nullable=True),
        sa.Column("tipo_pesagem_saida", sa.String(length=40), nullable=True),
        sa.Column("tipo_pesagem_interna", sa.String(length=40), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("tenant_id", "alvo_tipo", "alvo_id", name="uq_pondaxis_config_pesagem_tenant_alvo"),
    )
    op.create_index("ix_pondaxis_config_pesagem_tenant_id", "pondaxis_configuracoes_pesagem", ["tenant_id"])
    op.create_index(
        "ix_pondaxis_config_pesagem_tenant_alvo",
        "pondaxis_configuracoes_pesagem",
        ["tenant_id", "alvo_tipo", "alvo_id"],
    )

    bind = op.get_bind()

    # Data migration: migrar produtos com passa_pela_balanca = true
    produtos = bind.execute(
        sa.text(
            "SELECT id, tenant_id FROM cadastros_produtos "
            "WHERE passa_pela_balanca = true AND tenant_id IS NOT NULL"
        )
    ).fetchall()
    for prod_id, tenant_id in produtos:
        tipos = bind.execute(
            sa.text(
                "SELECT DISTINCT g.tipo_pesagem_padrao "
                "FROM pondaxis_produtos_grupos_captura pg "
                "JOIN pondaxis_grupos_captura g ON g.id = pg.grupo_id "
                "WHERE pg.produto_id = :pid AND pg.tenant_id = :tid "
                "AND g.tipo_pesagem_padrao IS NOT NULL"
            ),
            {"pid": prod_id, "tid": tenant_id},
        ).fetchall()
        tipo_unico = tipos[0][0] if len(tipos) == 1 else None
        tipo_entrada = tipo_unico if tipo_unico in ("UNICA", "DUPLA", "DUPLA_ENTRADA_DESCARGA", "MULTIPLA") else None
        tipo_saida = tipo_unico if tipo_unico in ("UNICA", "DUPLA", "DUPLA_SAIDA_CARREGAMENTO", "MULTIPLA") else None
        bind.execute(
            sa.text(
                "INSERT INTO pondaxis_configuracoes_pesagem "
                "(id, tenant_id, alvo_tipo, alvo_id, passa_pela_balanca, tipo_pesagem_entrada, tipo_pesagem_saida) "
                "VALUES (:id, :tid, 'PRODUTO', :aid, true, :te, :ts)"
            ),
            {"id": str(uuid.uuid4()), "tid": tenant_id, "aid": prod_id, "te": tipo_entrada, "ts": tipo_saida},
        )

    # Data migration: converter etapas_padrao -> momentos nos grupos e itens
    grupos = bind.execute(sa.text("SELECT id, etapas_padrao FROM pondaxis_grupos_captura")).fetchall()
    for gid, etapas_raw in grupos:
        momentos = _converter_etapas_para_momentos(etapas_raw)
        bind.execute(
            sa.text("UPDATE pondaxis_grupos_captura SET etapas_padrao = :m WHERE id = :gid"),
            {"m": json.dumps(momentos), "gid": gid},
        )

    itens = bind.execute(
        sa.text("SELECT id, etapas FROM pondaxis_grupos_campos_itens WHERE etapas IS NOT NULL")
    ).fetchall()
    for iid, etapas_raw in itens:
        momentos = _converter_etapas_para_momentos(etapas_raw)
        bind.execute(
            sa.text("UPDATE pondaxis_grupos_campos_itens SET etapas = :m WHERE id = :iid"),
            {"m": json.dumps(momentos), "iid": iid},
        )

    op.drop_column("pondaxis_grupos_captura", "tipo_pesagem_padrao")

    if bind.dialect.name == "postgresql":
        expr = "tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')"
        tbl = "pondaxis_configuracoes_pesagem"
        op.execute(sa.text(f'ALTER TABLE "{tbl}" ENABLE ROW LEVEL SECURITY'))
        op.execute(sa.text(f'ALTER TABLE "{tbl}" FORCE ROW LEVEL SECURITY'))
        op.execute(sa.text(f'CREATE POLICY {tbl}_select ON "{tbl}" FOR SELECT USING ({expr})'))
        op.execute(sa.text(f'CREATE POLICY {tbl}_insert ON "{tbl}" FOR INSERT WITH CHECK ({expr})'))
        op.execute(sa.text(f'CREATE POLICY {tbl}_update ON "{tbl}" FOR UPDATE USING ({expr}) WITH CHECK ({expr})'))
        op.execute(sa.text(f'CREATE POLICY {tbl}_delete ON "{tbl}" FOR DELETE USING ({expr})'))


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        tbl = "pondaxis_configuracoes_pesagem"
        for action in ("delete", "update", "insert", "select"):
            op.execute(sa.text(f'DROP POLICY IF EXISTS {tbl}_{action} ON "{tbl}"'))

    op.add_column(
        "pondaxis_grupos_captura",
        sa.Column("tipo_pesagem_padrao", sa.String(length=40), nullable=True),
    )
    op.drop_index("ix_pondaxis_config_pesagem_tenant_alvo", table_name="pondaxis_configuracoes_pesagem")
    op.drop_index("ix_pondaxis_config_pesagem_tenant_id", table_name="pondaxis_configuracoes_pesagem")
    op.drop_table("pondaxis_configuracoes_pesagem")
