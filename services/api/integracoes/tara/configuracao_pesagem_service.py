"""Serviço unificado de Configuração de Pesagem (Produto/Commodity) e tradução de Momentos."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from integracoes.models import PondaxisConfiguracaoPesagem

TIPOS_PESAGEM_POR_DIRECAO: dict[str, set[str]] = {
    "ENTRADA": {"UNICA", "DUPLA", "DUPLA_ENTRADA_DESCARGA", "MULTIPLA"},
    "SAIDA": {"UNICA", "DUPLA", "DUPLA_SAIDA_CARREGAMENTO", "MULTIPLA"},
    "INTERNA": {"UNICA", "DUPLA", "MULTIPLA"},
}

_ETAPA_PARA_MOMENTO: dict[str, str] = {
    "ABERTURA": "ABERTURA",
    "CHEGADA": "ABERTURA",
    "PRE_OPERACAO": "ABERTURA",
    "INTERMEDIARIA": "INTERMEDIARIA",
    "FECHAMENTO": "FECHAMENTO",
    "POS_DESCARGA": "FECHAMENTO",
    "SAIDA": "FECHAMENTO",
    "POS_OPERACAO": "FECHAMENTO",
}

_MOMENTO_PARA_ETAPAS_SYNC: dict[str, list[str]] = {
    "ABERTURA": ["UNICA", "CHEGADA", "PRE_OPERACAO"],
    "INTERMEDIARIA": ["INTERMEDIARIA"],
    "FECHAMENTO": ["UNICA", "POS_DESCARGA", "SAIDA", "POS_OPERACAO"],
}


def normalizar_momentos(valores: list[str] | None) -> list[str]:
    """Converte momentos ou etapas legadas em uma lista deduplicada de momentos canônicos.

    Args:
        valores: Lista de momentos (`ABERTURA`, `INTERMEDIARIA`, `FECHAMENTO`) ou etapas legadas.
    Return:
        Lista ordenada e deduplicada de momentos. Lista vazia significa qualquer etapa.
    """
    if not valores:
        return []
    resultado: list[str] = []
    for item in valores:
        momento = _ETAPA_PARA_MOMENTO.get(str(item).upper())
        if momento and momento not in resultado:
            resultado.append(momento)
    return resultado


def traduzir_momentos_para_etapas_pondaxis(
    momentos: list[str] | None,
    tipo_pesagem: str | None = None,
) -> list[str]:
    """Traduz momentos do DeepFarms para as etapas técnicas do Pondaxis.

    Args:
        momentos: Lista de momentos (`ABERTURA`, `INTERMEDIARIA`, `FECHAMENTO`) ou vazio.
        tipo_pesagem: Tipo de pesagem efetivo da ordem (`UNICA`, `DUPLA`, `MULTIPLA`, etc.).
    Return:
        Lista de etapas técnicas compatíveis com o contrato Pondaxis.
    """
    norm = normalizar_momentos(momentos)
    if tipo_pesagem is None:
        etapas: list[str] = []
        for momento in norm:
            for etapa in _MOMENTO_PARA_ETAPAS_SYNC.get(momento, []):
                if etapa not in etapas:
                    etapas.append(etapa)
        return etapas

    if tipo_pesagem == "UNICA":
        return ["UNICA"]

    if not norm:
        return []

    if tipo_pesagem == "MULTIPLA":
        mapa = {
            "ABERTURA": ["PRE_OPERACAO"],
            "INTERMEDIARIA": ["INTERMEDIARIA"],
            "FECHAMENTO": ["POS_OPERACAO"],
        }
    else:
        mapa = {
            "ABERTURA": ["CHEGADA"],
            "INTERMEDIARIA": [],
            "FECHAMENTO": ["POS_DESCARGA", "SAIDA"],
        }

    etapas_ordem: list[str] = []
    for momento in norm:
        for etapa in mapa.get(momento, []):
            if etapa not in etapas_ordem:
                etapas_ordem.append(etapa)
    return etapas_ordem


async def _set_rls(db: AsyncSession, tenant_id: str | UUID) -> UUID:
    tenant_str = str(tenant_id)
    await db.execute(text("SELECT set_config('app.current_tenant_id', :tenant, true)"), {"tenant": tenant_str})
    return UUID(tenant_str)


def _validar_tipo_para_direcao(tipo_pesagem: str | None, direcao: str) -> None:
    if tipo_pesagem is None:
        return
    permitidos = TIPOS_PESAGEM_POR_DIRECAO.get(direcao, set())
    if tipo_pesagem not in permitidos:
        raise HTTPException(
            status_code=422,
            detail=f"Tipo de pesagem '{tipo_pesagem}' não é compatível com a direção '{direcao}'.",
        )


def _serialize_config(row: PondaxisConfiguracaoPesagem) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "tenant_id": str(row.tenant_id),
        "alvo_tipo": row.alvo_tipo,
        "alvo_id": str(row.alvo_id),
        "passa_pela_balanca": bool(row.passa_pela_balanca),
        "subject_type_padrao": row.subject_type_padrao,
        "tipo_pesagem_entrada": row.tipo_pesagem_entrada,
        "tipo_pesagem_saida": row.tipo_pesagem_saida,
        "tipo_pesagem_interna": row.tipo_pesagem_interna,
    }


async def get_configuracao_pesagem(
    db: AsyncSession,
    tenant_id: str | UUID,
    alvo_tipo: str,
    alvo_id: UUID,
) -> dict[str, Any]:
    """Retorna a configuração de pesagem de um Produto ou Commodity (com defaults se ausente)."""
    tenant_uuid = await _set_rls(db, tenant_id)
    row = (
        await db.execute(
            select(PondaxisConfiguracaoPesagem).where(
                PondaxisConfiguracaoPesagem.tenant_id == tenant_uuid,
                PondaxisConfiguracaoPesagem.alvo_tipo == alvo_tipo,
                PondaxisConfiguracaoPesagem.alvo_id == alvo_id,
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        return _serialize_config(row)

    passa_balanca = False
    if alvo_tipo == "PRODUTO":
        from core.cadastros.produtos.models import Produto

        prod = await db.get(Produto, alvo_id)
        if prod is not None:
            passa_balanca = bool(prod.passa_pela_balanca)

    return {
        "id": None,
        "tenant_id": str(tenant_uuid),
        "alvo_tipo": alvo_tipo,
        "alvo_id": str(alvo_id),
        "passa_pela_balanca": passa_balanca,
        "subject_type_padrao": None,
        "tipo_pesagem_entrada": None,
        "tipo_pesagem_saida": None,
        "tipo_pesagem_interna": None,
    }


async def list_configuracoes_pesagem(
    db: AsyncSession,
    tenant_id: str | UUID,
    alvo_tipo: str | None = None,
    alvo_ids: list[UUID] | None = None,
) -> list[dict[str, Any]]:
    """Lista configurações de pesagem filtradas opcionalmente por alvo_tipo e alvo_ids."""
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = select(PondaxisConfiguracaoPesagem).where(PondaxisConfiguracaoPesagem.tenant_id == tenant_uuid)
    if alvo_tipo:
        stmt = stmt.where(PondaxisConfiguracaoPesagem.alvo_tipo == alvo_tipo)
    if alvo_ids:
        stmt = stmt.where(PondaxisConfiguracaoPesagem.alvo_id.in_(alvo_ids))
    rows = list((await db.execute(stmt)).scalars().all())
    return [_serialize_config(r) for r in rows]


async def put_configuracao_pesagem(
    db: AsyncSession,
    tenant_id: str | UUID,
    alvo_tipo: str,
    alvo_id: UUID,
    payload: Any,
) -> dict[str, Any]:
    """Cria ou atualiza a configuração de pesagem de um Produto ou Commodity."""
    _validar_tipo_para_direcao(payload.tipo_pesagem_entrada, "ENTRADA")
    _validar_tipo_para_direcao(payload.tipo_pesagem_saida, "SAIDA")
    _validar_tipo_para_direcao(payload.tipo_pesagem_interna, "INTERNA")

    tenant_uuid = await _set_rls(db, tenant_id)
    row = (
        await db.execute(
            select(PondaxisConfiguracaoPesagem).where(
                PondaxisConfiguracaoPesagem.tenant_id == tenant_uuid,
                PondaxisConfiguracaoPesagem.alvo_tipo == alvo_tipo,
                PondaxisConfiguracaoPesagem.alvo_id == alvo_id,
            )
        )
    ).scalar_one_or_none()

    if row is None:
        row = PondaxisConfiguracaoPesagem(
            tenant_id=tenant_uuid,
            alvo_tipo=alvo_tipo,
            alvo_id=alvo_id,
            passa_pela_balanca=bool(payload.passa_pela_balanca),
            subject_type_padrao=payload.subject_type_padrao,
            tipo_pesagem_entrada=payload.tipo_pesagem_entrada,
            tipo_pesagem_saida=payload.tipo_pesagem_saida,
            tipo_pesagem_interna=payload.tipo_pesagem_interna,
        )
        db.add(row)
    else:
        row.passa_pela_balanca = bool(payload.passa_pela_balanca)
        row.subject_type_padrao = payload.subject_type_padrao
        row.tipo_pesagem_entrada = payload.tipo_pesagem_entrada
        row.tipo_pesagem_saida = payload.tipo_pesagem_saida
        row.tipo_pesagem_interna = payload.tipo_pesagem_interna

    if alvo_tipo == "PRODUTO":
        from core.cadastros.produtos.models import Produto

        await db.execute(
            update(Produto)
            .where(Produto.id == alvo_id, Produto.tenant_id == tenant_uuid)
            .values(passa_pela_balanca=bool(payload.passa_pela_balanca))
        )

    await db.commit()
    await _set_rls(db, tenant_uuid)
    await db.refresh(row)
    return _serialize_config(row)


async def resolver_configuracao_pesagem(
    db: AsyncSession,
    tenant_id: str | UUID,
    alvo_tipo: str,
    alvo_id: UUID | None,
    direcao: str,
) -> dict[str, Any]:
    """Resolve sujeito e tipo de pesagem efetivos para um alvo e direção, com fallback UNICA."""
    default_subject = "VEICULO" if alvo_tipo == "COMMODITY" else "PRODUTO"
    if alvo_id is None:
        return {
            "passa_pela_balanca": False,
            "subject_type": default_subject,
            "tipo_pesagem": "UNICA",
            "configurado_para_direcao": False,
        }

    cfg = await get_configuracao_pesagem(db, tenant_id, alvo_tipo, alvo_id)
    campo_direcao = {
        "ENTRADA": "tipo_pesagem_entrada",
        "SAIDA": "tipo_pesagem_saida",
        "INTERNA": "tipo_pesagem_interna",
    }.get(direcao, "tipo_pesagem_entrada")

    tipo_configurado = cfg.get(campo_direcao)
    subject_configurado = cfg.get("subject_type_padrao")
    return {
        "passa_pela_balanca": bool(cfg.get("passa_pela_balanca")),
        "subject_type": subject_configurado or default_subject,
        "tipo_pesagem": tipo_configurado or "UNICA",
        "configurado_para_direcao": bool(tipo_configurado and subject_configurado),
    }
