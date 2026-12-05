from unittest.mock import AsyncMock, patch

import httpx
import pytest

from integracoes.balanca.client import BalancaServiceClient


@pytest.mark.asyncio
async def test_operadores_usam_rotas_de_api_client_e_headers_de_conta() -> None:
    client = BalancaServiceClient("https://pondaxis.example", "client", "secret")
    response = httpx.Response(200, json=[], request=httpx.Request("GET", "https://pondaxis.example/v1/client/operators"))
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=response) as request:
        assert await client.list_operators("tenant") == []
    assert request.call_args.args[0].endswith("/v1/client/operators")
    headers = request.call_args.kwargs["headers"]
    assert headers["X-Balanca-Client-ID"] == "client"
    assert headers["X-Balanca-Client-Secret"] == "secret"
    assert "X-Tenant-ID" not in headers


@pytest.mark.asyncio
async def test_criar_e_revogar_operador_nao_usam_endpoint_backoffice() -> None:
    client = BalancaServiceClient("https://pondaxis.example", "client", "secret")
    response = httpx.Response(200, json={"id": "operator"}, request=httpx.Request("POST", "https://pondaxis.example/v1/client/operators"))
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=response) as request:
        await client.create_operator("tenant", {"codigo": "op-1", "nome_exibicao": "Operador"})
        assert request.call_args.args[0].endswith("/v1/client/operators")
        await client.revoke_operator("tenant", "operator")
    assert request.call_args.args[0].endswith("/v1/client/operators/operator/revoke")
