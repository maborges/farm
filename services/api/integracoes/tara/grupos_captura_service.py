"""Serviço de Grupos de Campos de Captura e associação N:N com Produtos."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from integracoes.models import (
    PondaxisCampoCaptura,
    PondaxisGrupoCampoItem,
    PondaxisGrupoCaptura,
    PondaxisProdutoGrupoCaptura,
)

from .schemas import (
    GrupoCampoItemInput,
    GrupoCapturaCreate,
    GrupoCapturaUpdate,
    ProdutoGruposCapturaPut,
)


async def _set_rls(db: AsyncSession, tenant_id: str | UUID) -> UUID:
    tenant_str = str(tenant_id)
    await db.execute(text("SELECT set_config('app.current_tenant_id', :tenant, true)"), {"tenant": tenant_str})
    return UUID(tenant_str)


def _serialize_grupo(
    grupo: PondaxisGrupoCaptura,
    itens: list[tuple[PondaxisGrupoCampoItem, PondaxisCampoCaptura]],
) -> dict[str, Any]:
    return {
        "id": str(grupo.id),
        "tenant_id": str(grupo.tenant_id),
        "pondaxis_id": grupo.pondaxis_id,
        "nome": grupo.nome,
        "descricao": grupo.descricao,
        "etapas_padrao": list(grupo.etapas_padrao or []),
        "direcoes_padrao": list(grupo.direcoes_padrao or []),
        "status": grupo.status,
        "itens": [
            {
                "id": str(item.id),
                "campo_captura_id": str(item.campo_captura_id),
                "chave": campo.chave,
                "rotulo": campo.rotulo,
                "tipo": campo.tipo,
                "opcoes": campo.opcoes,
                "unidade": campo.unidade,
                "valor_padrao": campo.valor_padrao,
                "ordem": item.ordem,
                "obrigatorio": bool(item.obrigatorio),
                "etapas": item.etapas,
                "direcoes": item.direcoes,
            }
            for item, campo in itens
        ],
    }


async def _load_grupo_itens(
    db: AsyncSession, tenant_uuid: UUID, grupo_ids: list[UUID]
) -> dict[UUID, list[tuple[PondaxisGrupoCampoItem, PondaxisCampoCaptura]]]:
    if not grupo_ids:
        return {}
    stmt = (
        select(PondaxisGrupoCampoItem, PondaxisCampoCaptura)
        .join(PondaxisCampoCaptura, PondaxisGrupoCampoItem.campo_captura_id == PondaxisCampoCaptura.id)
        .where(
            PondaxisGrupoCampoItem.tenant_id == tenant_uuid,
            PondaxisGrupoCampoItem.grupo_id.in_(grupo_ids),
        )
        .order_by(PondaxisGrupoCampoItem.ordem.asc())
    )
    by_grupo: dict[UUID, list[tuple[PondaxisGrupoCampoItem, PondaxisCampoCaptura]]] = {gid: [] for gid in grupo_ids}
    for item, campo in (await db.execute(stmt)).all():
        by_grupo.setdefault(item.grupo_id, []).append((item, campo))
    return by_grupo


async def _replace_grupo_itens(
    db: AsyncSession,
    tenant_uuid: UUID,
    grupo_id: UUID,
    itens: list[GrupoCampoItemInput],
) -> None:
    campos = list(
        (await db.execute(select(PondaxisCampoCaptura).where(PondaxisCampoCaptura.tenant_id == tenant_uuid)))
        .scalars()
        .all()
    )
    by_id = {str(c.id): c for c in campos}
    await db.execute(
        delete(PondaxisGrupoCampoItem).where(
            PondaxisGrupoCampoItem.tenant_id == tenant_uuid,
            PondaxisGrupoCampoItem.grupo_id == grupo_id,
        )
    )
    for item in itens:
        campo = by_id.get(item.campo_captura_id)
        if campo is None:
            raise HTTPException(404, f"Campo de captura '{item.campo_captura_id}' não encontrado.")
        db.add(
            PondaxisGrupoCampoItem(
                tenant_id=tenant_uuid,
                grupo_id=grupo_id,
                campo_captura_id=campo.id,
                ordem=item.ordem,
                obrigatorio=item.obrigatorio,
                etapas=list(item.etapas) if item.etapas is not None else None,
                direcoes=list(item.direcoes) if item.direcoes is not None else None,
            )
        )


async def list_grupos_captura(
    db: AsyncSession, tenant_id: str | UUID, status: str | None = None
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = select(PondaxisGrupoCaptura).where(PondaxisGrupoCaptura.tenant_id == tenant_uuid)
    if status:
        stmt = stmt.where(PondaxisGrupoCaptura.status == status)
    grupos = list((await db.execute(stmt.order_by(PondaxisGrupoCaptura.nome.asc()))).scalars().all())
    itens_map = await _load_grupo_itens(db, tenant_uuid, [g.id for g in grupos])
    return [_serialize_grupo(g, itens_map.get(g.id, [])) for g in grupos]


async def create_grupo_captura(
    db: AsyncSession, tenant_id: str | UUID, payload: GrupoCapturaCreate
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    existing = (
        await db.execute(
            select(PondaxisGrupoCaptura).where(
                PondaxisGrupoCaptura.tenant_id == tenant_uuid,
                PondaxisGrupoCaptura.nome == payload.nome,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(409, f"Já existe um grupo com o nome '{payload.nome}'.")

    grupo = PondaxisGrupoCaptura(
        tenant_id=tenant_uuid,
        nome=payload.nome,
        descricao=payload.descricao,
        etapas_padrao=list(payload.etapas_padrao),
        direcoes_padrao=list(payload.direcoes_padrao),
        status=payload.status,
    )
    db.add(grupo)
    await db.flush()
    if payload.itens:
        await _replace_grupo_itens(db, tenant_uuid, grupo.id, payload.itens)
    await db.commit()
    await _set_rls(db, tenant_uuid)
    await db.refresh(grupo)
    itens_map = await _load_grupo_itens(db, tenant_uuid, [grupo.id])
    return _serialize_grupo(grupo, itens_map.get(grupo.id, []))


async def update_grupo_captura(
    db: AsyncSession, tenant_id: str | UUID, grupo_id: UUID, payload: GrupoCapturaUpdate
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    grupo = (
        await db.execute(
            select(PondaxisGrupoCaptura).where(
                PondaxisGrupoCaptura.id == grupo_id,
                PondaxisGrupoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if grupo is None:
        raise HTTPException(404, "Grupo de captura não encontrado.")

    data = payload.model_dump(exclude_unset=True)
    itens = data.pop("itens", None)
    for key, value in data.items():
        setattr(grupo, key, value)
    if payload.itens is not None:
        await _replace_grupo_itens(db, tenant_uuid, grupo.id, payload.itens)
    await db.commit()
    await _set_rls(db, tenant_uuid)
    await db.refresh(grupo)
    itens_map = await _load_grupo_itens(db, tenant_uuid, [grupo.id])
    return _serialize_grupo(grupo, itens_map.get(grupo.id, []))


async def delete_grupo_captura(db: AsyncSession, tenant_id: str | UUID, grupo_id: UUID) -> None:
    tenant_uuid = await _set_rls(db, tenant_id)
    grupo = (
        await db.execute(
            select(PondaxisGrupoCaptura).where(
                PondaxisGrupoCaptura.id == grupo_id,
                PondaxisGrupoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if grupo is None:
        raise HTTPException(404, "Grupo de captura não encontrado.")
    await db.delete(grupo)
    await db.commit()


async def get_produto_grupos_captura(
    db: AsyncSession, tenant_id: str | UUID, produto_id: UUID
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisProdutoGrupoCaptura, PondaxisGrupoCaptura)
        .join(PondaxisGrupoCaptura, PondaxisProdutoGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
        .where(
            PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisProdutoGrupoCaptura.produto_id == produto_id,
        )
        .order_by(PondaxisProdutoGrupoCaptura.ordem.asc())
    )
    rows = (await db.execute(stmt)).all()
    itens_map = await _load_grupo_itens(db, tenant_uuid, [g.id for _, g in rows])
    return [
        {
            "id": str(assoc.id),
            "produto_id": str(assoc.produto_id),
            "grupo_id": str(assoc.grupo_id),
            "ordem": assoc.ordem,
            "grupo": _serialize_grupo(grupo, itens_map.get(grupo.id, [])),
        }
        for assoc, grupo in rows
    ]


async def put_produto_grupos_captura(
    db: AsyncSession,
    tenant_id: str | UUID,
    produto_id: UUID,
    payload: ProdutoGruposCapturaPut,
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    grupos = list(
        (await db.execute(select(PondaxisGrupoCaptura).where(PondaxisGrupoCaptura.tenant_id == tenant_uuid)))
        .scalars()
        .all()
    )
    by_id = {str(g.id): g for g in grupos}

    resolved: list[tuple[PondaxisGrupoCaptura, int]] = []
    for item in payload.grupos:
        grupo = by_id.get(item.grupo_id)
        if grupo is None:
            raise HTTPException(404, f"Grupo de captura '{item.grupo_id}' não encontrado.")
        resolved.append((grupo, item.ordem))

    await db.execute(
        delete(PondaxisProdutoGrupoCaptura).where(
            PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisProdutoGrupoCaptura.produto_id == produto_id,
        )
    )
    for grupo, ordem in resolved:
        db.add(
            PondaxisProdutoGrupoCaptura(
                tenant_id=tenant_uuid,
                produto_id=produto_id,
                grupo_id=grupo.id,
                ordem=ordem,
            )
        )
    await db.commit()
    return await get_produto_grupos_captura(db, tenant_uuid, produto_id)


async def resolver_campos_captura_para_produtos(
    db: AsyncSession,
    tenant_id: str | UUID,
    produto_ids: list[UUID],
) -> list[dict[str, Any]]:
    """Resolve campos de captura de 0, 1 ou N grupos vinculados aos produtos para envio em contexto.campos_captura."""
    if not produto_ids:
        return []
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisProdutoGrupoCaptura, PondaxisGrupoCaptura)
        .join(PondaxisGrupoCaptura, PondaxisProdutoGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
        .where(
            PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisProdutoGrupoCaptura.produto_id.in_(produto_ids),
            PondaxisGrupoCaptura.status == "ATIVO",
        )
        .order_by(PondaxisProdutoGrupoCaptura.ordem.asc())
    )
    assocs = (await db.execute(stmt)).all()
    if not assocs:
        return []

    grupo_ids = [grupo.id for _, grupo in assocs]
    itens_map = await _load_grupo_itens(db, tenant_uuid, grupo_ids)

    by_chave: dict[str, dict[str, Any]] = {}
    ordered_keys: list[str] = []

    for _, grupo in assocs:
        for item, campo in itens_map.get(grupo.id, []):
            if campo.status != "ATIVO":
                continue
            etapas = list(item.etapas) if item.etapas is not None else list(grupo.etapas_padrao or [])
            direcoes = list(item.direcoes) if item.direcoes is not None else list(grupo.direcoes_padrao or [])
            if campo.chave not in by_chave:
                ordered_keys.append(campo.chave)
                entry: dict[str, Any] = {
                    "chave": campo.chave,
                    "rotulo": campo.rotulo,
                    "tipo": campo.tipo,
                    "obrigatorio": bool(item.obrigatorio),
                    "etapas": etapas,
                    "direcoes": direcoes,
                }
                if campo.tipo == "SELECAO" and campo.opcoes:
                    entry["opcoes"] = list(campo.opcoes)
                if campo.unidade is not None:
                    entry["unidade"] = campo.unidade
                if campo.valor_padrao is not None:
                    entry["valor_padrao"] = campo.valor_padrao
                by_chave[campo.chave] = entry
            else:
                existing = by_chave[campo.chave]
                existing["obrigatorio"] = existing["obrigatorio"] or bool(item.obrigatorio)
                if not existing["etapas"] or not etapas:
                    existing["etapas"] = []
                else:
                    existing["etapas"] = list(dict.fromkeys([*existing["etapas"], *etapas]))
                if not existing["direcoes"] or not direcoes:
                    existing["direcoes"] = []
                else:
                    existing["direcoes"] = list(dict.fromkeys([*existing["direcoes"], *direcoes]))

    return [by_chave[k] for k in ordered_keys]
