from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from integracoes.tara.configuracao_pesagem_service import (
    normalizar_momentos,
    put_configuracao_pesagem,
    resolver_configuracao_pesagem,
)
from integracoes.tara.schemas import ConfiguracaoPesagemPut, GrupoCapturaCreate


class _ScalarResult:
    def __init__(self, value):
        self._value = value

    def scalar_one_or_none(self):
        return self._value


@pytest.mark.asyncio
async def test_resolver_configuracao_pesagem_retorna_fallback_unica_quando_nao_configurado() -> None:
    session = AsyncMock()
    session.execute.return_value = _ScalarResult(None)
    session.get.return_value = SimpleNamespace(passa_pela_balanca=True)

    res = await resolver_configuracao_pesagem(session, str(uuid4()), "PRODUTO", uuid4(), "ENTRADA")
    assert res["passa_pela_balanca"] is True
    assert res["tipo_pesagem"] == "UNICA"
    assert res["subject_type"] == "PRODUTO"
    assert res["configurado_para_direcao"] is False


@pytest.mark.asyncio
async def test_put_configuracao_pesagem_rejeita_tipo_incompativel_com_direcao() -> None:
    session = AsyncMock()
    with pytest.raises(HTTPException) as exc:
        await put_configuracao_pesagem(
            session,
            str(uuid4()),
            "PRODUTO",
            uuid4(),
            ConfiguracaoPesagemPut(
                passa_pela_balanca=True,
                tipo_pesagem_entrada="DUPLA_SAIDA_CARREGAMENTO",
            ),
        )
    assert exc.value.status_code == 422


def test_normalizar_momentos_aceita_valores_legados_e_canonicos() -> None:
    assert normalizar_momentos(["CHEGADA", "PRE_OPERACAO", "SAIDA"]) == ["ABERTURA", "FECHAMENTO"]
    assert normalizar_momentos(["UNICA"]) == ["ABERTURA", "FECHAMENTO"]


def test_capture_group_schema_aceita_momentos() -> None:
    grupo = GrupoCapturaCreate(
        nome="Grãos",
        momentos_padrao=["ABERTURA", "FECHAMENTO"],
        direcoes_padrao=["ENTRADA"],
    )
    assert grupo.momentos_padrao == ["ABERTURA", "FECHAMENTO"]
