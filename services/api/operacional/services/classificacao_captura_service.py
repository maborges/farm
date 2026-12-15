"""Cálculo e normalização de classificação/qualidade a partir de contexto.dados_captura."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


@dataclass(frozen=True)
class ClassificacaoResultado:
    """Resultado do cálculo de descontos e peso líquido classificado."""

    umidade_pct: float | None
    impureza_pct: float | None
    broca_pct: float | None
    avariados_pct: float | None
    safra: str | None
    desconto_umidade_kg: float
    desconto_impureza_kg: float
    desconto_defeitos_kg: float
    desconto_total_kg: float
    peso_liquido_classificado_kg: float


def extrair_numero(dados_captura: dict[str, Any], *chaves: str) -> float | None:
    """Extrai um valor numérico de dados_captura sem aceitar booleanos."""
    for chave in chaves:
        if chave not in dados_captura:
            continue
        valor = dados_captura[chave]
        if valor is None or isinstance(valor, bool):
            continue
        if isinstance(valor, (int, float, Decimal)):
            return float(valor)
        if isinstance(valor, str) and valor.strip():
            try:
                return float(valor.strip().replace(",", "."))
            except ValueError:
                continue
    return None


def extrair_texto(dados_captura: dict[str, Any], *chaves: str) -> str | None:
    """Extrai uma string não vazia de dados_captura."""
    for chave in chaves:
        valor = dados_captura.get(chave)
        if isinstance(valor, str) and valor.strip():
            return valor.strip()
    return None


def mesclar_dados_captura(
    existente: dict[str, Any] | None,
    novo: dict[str, Any] | None,
) -> dict[str, Any]:
    """Mescla dados_captura preservando campos de etapas anteriores."""
    resultado: dict[str, Any] = dict(existente) if isinstance(existente, dict) else {}
    if isinstance(novo, dict):
        for chave, valor in novo.items():
            if valor is not None:
                resultado[chave] = valor
    return resultado


async def carregar_papeis_classificacao(session: AsyncSession, tenant_id: UUID | str) -> dict[str, str]:
    """Carrega mapeamento {chave: classificacao_papel} dos campos configurados no tenant."""
    from integracoes.models import PondaxisCampoCaptura

    tenant_uuid = tenant_id if isinstance(tenant_id, UUID) else UUID(str(tenant_id))
    rows = (
        await session.execute(
            select(PondaxisCampoCaptura.chave, PondaxisCampoCaptura.classificacao_papel).where(
                PondaxisCampoCaptura.tenant_id == tenant_uuid,
                PondaxisCampoCaptura.classificacao_papel != "NENHUM",
            )
        )
    ).all()
    return {str(chave): str(papel) for chave, papel in rows if papel}


def _chaves_por_papel(papeis_por_chave: dict[str, str] | None, papel: str, fallbacks: tuple[str, ...]) -> tuple[str, ...]:
    if not papeis_por_chave:
        return fallbacks
    configuradas = tuple(k for k, v in papeis_por_chave.items() if v == papel)
    return tuple(dict.fromkeys([*configuradas, *fallbacks]))


def calcular_classificacao_recebimento(
    peso_liquido_kg: float,
    dados_captura: dict[str, Any],
    *,
    umidade_padrao: float = 14.0,
    impureza_padrao: float = 1.0,
    papeis_por_chave: dict[str, str] | None = None,
) -> ClassificacaoResultado:
    """Calcula descontos de umidade, impureza e defeitos (broca/avariados) sobre o peso líquido.

    Args:
        peso_liquido_kg: Peso líquido aferido na balança (bruto - tara).
        dados_captura: Dicionário `contexto.dados_captura` retornado pelo Pondaxis.
        umidade_padrao: Umidade padrão MAPA (%) da cultura/commodity.
        impureza_padrao: Impureza padrão (%) da cultura/commodity.
        papeis_por_chave: Mapeamento opcional {chave: classificacao_papel}.

    Returns:
        ClassificacaoResultado com descontos detalhados e peso líquido classificado.
    """
    umidade_pct = extrair_numero(
        dados_captura, *_chaves_por_papel(papeis_por_chave, "UMIDADE", ("umidade_pct", "umidade"))
    )
    impureza_pct = extrair_numero(
        dados_captura, *_chaves_por_papel(papeis_por_chave, "IMPUREZA", ("impureza_pct", "impureza"))
    )
    safra = extrair_texto(dados_captura, *_chaves_por_papel(papeis_por_chave, "SAFRA", ("safra",)))

    defeito_chaves = _chaves_por_papel(papeis_por_chave, "DEFEITO", ("broca_pct", "broca", "avariados_pct", "avariados"))
    broca_pct = extrair_numero(dados_captura, "broca_pct", "broca")
    avariados_pct = extrair_numero(dados_captura, "avariados_pct", "avariados")
    soma_defeitos_pct = sum(
        max(0.0, v)
        for k in defeito_chaves
        if (v := extrair_numero(dados_captura, k)) is not None
    )

    peso_base = max(0.0, float(peso_liquido_kg))

    if umidade_pct is not None and umidade_pct > umidade_padrao and umidade_padrao < 100.0:
        peso_seco = peso_base * (100.0 - min(100.0, umidade_pct)) / (100.0 - umidade_padrao)
    else:
        peso_seco = peso_base
    desc_umidade = max(0.0, peso_base - peso_seco)

    if impureza_pct is not None and impureza_pct > impureza_padrao and impureza_padrao < 100.0:
        peso_apos_impureza = peso_seco * (100.0 - min(100.0, impureza_pct)) / (100.0 - impureza_padrao)
    else:
        peso_apos_impureza = peso_seco
    desc_impureza = max(0.0, peso_seco - peso_apos_impureza)

    pct_defeitos = min(100.0, soma_defeitos_pct)
    desc_defeitos = max(0.0, peso_apos_impureza * (pct_defeitos / 100.0))

    desconto_total = round(desc_umidade + desc_impureza + desc_defeitos, 3)
    peso_classificado = round(max(0.0, peso_base - desconto_total), 3)

    return ClassificacaoResultado(
        umidade_pct=umidade_pct,
        impureza_pct=impureza_pct,
        broca_pct=broca_pct,
        avariados_pct=avariados_pct,
        safra=safra,
        desconto_umidade_kg=round(desc_umidade, 3),
        desconto_impureza_kg=round(desc_impureza, 3),
        desconto_defeitos_kg=round(desc_defeitos, 3),
        desconto_total_kg=desconto_total,
        peso_liquido_classificado_kg=peso_classificado,
    )
