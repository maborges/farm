"""Cliente HTTP versionado da Plataforma TARA."""

from __future__ import annotations

import asyncio
import hashlib
import json
from typing import Any

import httpx


def to_array(value: Any) -> list[Any]:
    """Normaliza resposta da API Pondaxis para lista, aceitando array direto ou {items}."""
    if isinstance(value, list):
        return value
    if isinstance(value, dict) and isinstance(value.get("items"), list):
        return value["items"]
    return []


def to_paginated(value: Any) -> dict[str, Any]:
    """Normaliza resposta paginada por cursor para {items, next_cursor}."""
    items = to_array(value)
    next_cursor = value.get("next_cursor") if isinstance(value, dict) and isinstance(value.get("next_cursor"), str) else None
    return {"items": items, "next_cursor": next_cursor}


class TaraApiError(RuntimeError):
    """Erro sanitizado retornado pela API Pondaxis."""

    def __init__(self, status_code: int, detail: str = "Erro na Plataforma Pondaxis") -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


PondaxisApiError = TaraApiError


class TaraClient:
    """Implementa somente os endpoints HTTP públicos e versionados do Pondaxis."""

    def __init__(self, base_url: str, client_id: str, client_secret: str, timeout: float = 15) -> None:
        self.base_url = str(base_url).rstrip("/")
        self.client_id, self.client_secret = client_id, client_secret
        self.timeout = timeout

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json", "X-Balanca-Client-ID": self.client_id, "X-Balanca-Client-Secret": self.client_secret}
        return headers

    async def _request(self, method: str, path: str, *, json: Any = None, params: dict[str, str] | None = None, idempotency_key: str | None = None) -> Any:
        """Executa requisição com retry apenas para falhas transitórias."""
        retryable = method == "GET" or bool(idempotency_key)
        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=self.timeout) as http:
                    headers = self._headers()
                    if idempotency_key:
                        headers["Idempotency-Key"] = idempotency_key
                    response = await http.request(method, f"{self.base_url}{path}", headers=headers, json=json, params=params)
            except httpx.HTTPError as exc:
                if not retryable or attempt == 2:
                    raise TaraApiError(503, "Plataforma Pondaxis indisponível") from exc
                await asyncio.sleep(2**attempt)
                continue
            if response.status_code not in (429,) and response.status_code < 500:
                if response.is_error:
                    try:
                        body = response.json()
                    except ValueError:
                        body = {}
                    detail = body.get("detail") if isinstance(body, dict) else None
                    if response.status_code == 401:
                        if isinstance(detail, str) and "backoffice" in detail.lower():
                            message = f"Endpoint exige autenticação de backoffice no Pondaxis ({detail})."
                        else:
                            message = "Credencial do sistema cliente não autenticada no Pondaxis."
                    elif response.status_code == 403:
                        message = "Sistema cliente não autorizado a executar esta operação no Pondaxis."
                    else:
                        message = detail or f"Pondaxis recusou a operação ({response.status_code})"
                    raise TaraApiError(response.status_code, message)
                return response.json() if response.content else None
            if not retryable or attempt == 2:
                raise TaraApiError(response.status_code, f"Falha temporária do Pondaxis ({response.status_code})")
            await asyncio.sleep(2**attempt)
        raise TaraApiError(503, "Plataforma Pondaxis indisponível")

    async def register_client(self, payload: dict[str, Any]) -> Any:
        """Registra a identidade do sistema dentro da Conta (clients:write).

        A credencial API Client usada aqui precisa ser provisionada previamente
        pelo backoffice/portal Pondaxis; esta operação não cria credenciais.
        """
        key = f"{payload.get('sistema_cliente')}:{payload.get('tenant_cliente_id')}"
        return await self._request("POST", "/v1/clients", json=payload, idempotency_key=key)

    async def create_order(self, payload: dict[str, Any]) -> Any:
        """Cria ou recupera uma Ordem identificada pelas referências estáveis."""
        key = self.order_idempotency_key(payload)
        try:
            return await self._request("POST", "/v1/orders", json=payload, idempotency_key=key)
        except TaraApiError as exc:
            if exc.status_code != 409 or "referência externa já existe" not in exc.detail.lower():
                raise
            existing = await self.find_order_by_external_reference(str(payload.get("external_reference") or ""))
            if existing is None:
                raise
            return existing

    async def find_order_by_external_reference(self, external_reference: str) -> dict[str, Any] | None:
        """Busca ordem existente pela referência, percorrendo páginas do Pondaxis."""
        cursor: str | None = None
        seen_cursors: set[str] = set()
        while True:
            page = await self.list_orders(limit=100, cursor=cursor)
            for order in page["items"]:
                if not isinstance(order, dict):
                    continue
                for key in ("order", "data", "item"):
                    if isinstance(order.get(key), dict):
                        order = order[key]
                        break
                reference = order.get("external_reference") or order.get("referencia_externa")
                if reference == external_reference:
                    return order
            cursor = page["next_cursor"]
            if not cursor or cursor in seen_cursors:
                return None
            seen_cursors.add(cursor)

    @staticmethod
    def order_idempotency_key(payload: dict[str, Any]) -> str:
        """Qualifica a idempotência pela identidade externa completa.

        A API Pondaxis também escopa idempotência pela Conta autenticada; o digest
        mantém o header curto e evita ambiguidades quando referências contêm `:`.
        """
        identity = [
            payload.get("client_system"),
            payload.get("client_tenant_id"),
            payload.get("external_reference"),
        ]
        if all(isinstance(value, str) and value for value in identity):
            canonical = json.dumps(identity, ensure_ascii=False, separators=(",", ":"))
            digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
            return f"tara-order:{digest}"
        return str(payload.get("correlation_id") or "tara-order:missing-identity")

    async def create_operator(self, payload: dict[str, Any]) -> Any:
        """Registra uma projeção de operador usando somente a API pública."""
        key = str(payload.get("external_id") or payload.get("identificador_externo"))
        external_id = str(payload.get("external_id") or payload.get("identificador_externo") or "").strip()
        display_name = str(payload.get("display_name") or payload.get("nome_exibicao") or "").strip()
        tara_payload = {
            "codigo": external_id,
            "nome_exibicao": display_name,
            "identificador_externo": external_id or None,
        }
        return await self._request("POST", "/v1/client/operators", json=tara_payload, idempotency_key=key)

    async def list_operators(self) -> list[dict[str, Any]]:
        """Consulta operadores disponíveis para o cliente na Conta Pondaxis."""
        return to_array(await self._request("GET", "/v1/client/operators"))

    async def revoke_operator(self, operator_id: str) -> Any:
        """Revoga um operador pela referência pública retornada pelo Pondaxis."""
        return await self._request("POST", f"/v1/client/operators/{operator_id}/revoke", json={})

    async def list_stations(self) -> list[dict[str, Any]]:
        """Lista estações da conta no Pondaxis (GET /v1/stations)."""
        return to_array(await self._request("GET", "/v1/stations"))

    async def list_catalog(self, kind: str, params: dict[str, str] | None = None) -> list[dict[str, Any]]:
        """Lista registros de um catálogo operacional (GET /v1/catalogs/{kind})."""
        return to_array(await self._request("GET", f"/v1/catalogs/{kind}", params=params))

    async def upsert_catalog_item(self, kind: str, payload: dict[str, Any]) -> Any:
        """Cria ou atualiza item individual de catálogo (POST /v1/catalogs/{kind})."""
        ext_id = payload.get("external_id")
        key = f"catalog:{kind}:{ext_id}" if isinstance(ext_id, str) and ext_id else None
        return await self._request("POST", f"/v1/catalogs/{kind}", json=payload, idempotency_key=key)

    async def update_catalog_product(self, produto_id: str, payload: dict[str, Any]) -> Any:
        """Atualiza parcialmente um produto no Pondaxis (PATCH /v1/catalogs/produtos/{produto_id})."""
        return await self._request("PATCH", f"/v1/catalogs/produtos/{produto_id}", json=payload)

    async def inactivate_catalog_product(self, produto_id: str) -> Any:
        """Inativa (soft-delete) um produto no Pondaxis (POST /v1/catalogs/produtos/{produto_id}/inativar)."""
        return await self._request("POST", f"/v1/catalogs/produtos/{produto_id}/inativar")

    async def reactivate_catalog_product(self, produto_id: str) -> Any:
        """Reativa um produto no Pondaxis (POST /v1/catalogs/produtos/{produto_id}/reativar)."""
        return await self._request("POST", f"/v1/catalogs/produtos/{produto_id}/reativar")

    async def import_catalog(self, kind: str, items: list[dict[str, Any]]) -> Any:
        """Importa itens em lote usando o formato definido para cada catálogo Pondaxis."""
        # Pondaxis accepts campos-captura as a bare array; grupos requires an
        # {items: [...]} envelope; produtos remains a bare array.
        payload: Any = {"items": items} if kind == "grupos-campos-captura" else items
        return await self._request("POST", f"/v1/catalogs/{kind}/import", json=payload)

    async def get_order(self, order_id: str) -> Any:
        """Consulta uma Ordem por seu identificador Pondaxis."""
        return await self._request("GET", f"/v1/orders/{order_id}")

    async def list_orders(self, limit: int = 100, cursor: str | None = None, status: str | None = None) -> dict[str, Any]:
        params: dict[str, str] = {"limit": str(limit)}
        if cursor is not None:
            params["cursor"] = cursor
        if status:
            params["status"] = status
        return to_paginated(await self._request("GET", "/v1/orders", params=params))

    async def get_order_official_marks(self, order_id: str) -> list[dict[str, Any]]:
        """Lista marcos oficiais eleitos em ordens de pesagem múltipla."""
        return to_array(await self._request("GET", f"/v1/orders/{order_id}/official-marks"))

    async def create_order_official_mark(self, order_id: str, payload: dict[str, Any]) -> Any:
        """Elege marco oficial de entrada/saída para ordem múltipla."""
        return await self._request("POST", f"/v1/orders/{order_id}/official-marks", json=payload)

    async def get_order_result_history(self, order_id: str) -> list[dict[str, Any]]:
        """Consulta histórico de resultados da ordem."""
        return to_array(await self._request("GET", f"/v1/orders/{order_id}/result-history"))

    async def reconcile_order(self, order_id: str, payload: dict[str, Any]) -> Any:
        """Executa conciliação em nível de ordem."""
        return await self._request("POST", f"/v1/orders/{order_id}/reconciliation", json=payload)

    async def get_order_reconciliation_audit(self, order_id: str) -> list[dict[str, Any]]:
        """Consulta trilha de auditoria de conciliação da ordem."""
        return to_array(await self._request("GET", f"/v1/orders/{order_id}/reconciliation-audit"))

    async def list_weighings(self, limit: int = 100, cursor: str | None = None, status: str | None = None) -> dict[str, Any]:
        """Consulta uma página sem interpretar o cursor opaco."""
        params: dict[str, str] = {"limit": str(limit)}
        if cursor is not None:
            params["cursor"] = cursor
        if status:
            params["status"] = status
        return to_paginated(await self._request("GET", "/v1/weighings", params=params))

    async def reconcile_weighing(self, weighing_id: str, payload: dict[str, Any]) -> Any:
        """Concilia pesagem avulsa (VINCULADA, CRIAR_ORDEM, PENDENTE_RECONCILIACAO, REJEITADA)."""
        return await self._request("POST", f"/v1/weighings/{weighing_id}/reconcile", json=payload)

    async def list_events(self, limit: int = 100, cursor: str | None = None) -> list[dict[str, Any]]:
        """Consulta eventos para recuperação e reconciliação (GET /v1/events retorna array direto)."""
        params: dict[str, str] = {"limit": str(limit)}
        if cursor is not None:
            params["cursor"] = cursor
        return to_array(await self._request("GET", "/v1/events", params=params))

    async def list_pending_delivery(self, limit: int = 100, cursor: str | None = None) -> dict[str, Any]:
        """Consulta outbox pendente (GET /v1/delivery/pending retorna paginação por cursor)."""
        params: dict[str, str] = {"limit": str(limit)}
        if cursor is not None:
            params["cursor"] = cursor
        return to_paginated(await self._request("GET", "/v1/delivery/pending", params=params))

    async def ack_delivery(self, event_ids: list[str]) -> Any:
        """Confirma leitura de eventos do outbox (POST /v1/delivery/ack)."""
        return await self._request("POST", "/v1/delivery/ack", json={"event_ids": event_ids})

    async def test_connection(self) -> Any:
        """Valida credenciais e alcance da Conta por uma consulta leve."""
        return await self._request("GET", "/v1/weighings", params={"limit": "1"})

    async def get_webhook(self) -> Any:
        """Consulta a configuração de webhook da Conta."""
        return await self._request("GET", "/v1/webhooks")

    async def manage_webhook(self, payload: dict[str, Any]) -> Any:
        """Cria ou atualiza o webhook da Conta."""
        return await self._request("PUT", "/v1/webhooks", json=payload)

    async def replay_webhook(self, payload: dict[str, Any]) -> Any:
        """Solicita reprocessamento de entrega sem duplicar negócio local."""
        return await self._request("POST", "/v1/webhooks/replay", json=payload)

    async def activate_station(self, payload: dict[str, Any]) -> Any:
        """Ativa uma Estação através do endpoint público do Pondaxis."""
        return await self._request("POST", "/v1/stations/activate", json=payload)

    async def redirect_order_station(self, order_id: str, estacao_id: str | None) -> Any:
        """Redireciona uma ordem para outra estação compatível (PATCH /v1/orders/{id}/station)."""
        return await self._request("PATCH", f"/v1/orders/{order_id}/station", json={"estacao_id": estacao_id})

    async def update_order(self, order_id: str, payload: dict[str, Any]) -> Any:
        """Atualiza contexto/correlação/estação de uma ordem (PATCH /v1/orders/{id})."""
        return await self._request("PATCH", f"/v1/orders/{order_id}", json=payload)

    async def cancel_order(self, order_id: str, payload: dict[str, Any]) -> Any:
        """Cancela ou aborta uma ordem de pesagem (POST /v1/orders/{id}/cancel)."""
        return await self._request("POST", f"/v1/orders/{order_id}/cancel", json=payload)

    async def get_station_capture_fields(self, station_id: str) -> Any:
        """Consulta os campos de captura associados a uma estação (GET /v1/stations/{station_id}/capture-fields)."""
        return await self._request("GET", f"/v1/stations/{station_id}/capture-fields")

    async def put_station_capture_fields(self, station_id: str, campos_captura: list[dict[str, Any]]) -> Any:
        """Associa campos de captura a uma estação mantendo ordem e sobrescritas (PUT /v1/stations/{station_id}/capture-fields)."""
        return await self._request(
            "PUT",
            f"/v1/stations/{station_id}/capture-fields",
            json={"campos_captura": campos_captura},
        )

    async def get_product_capture_groups(self, produto_ref: str) -> Any:
        """Consulta os grupos de captura associados a um produto no Pondaxis (GET /v1/catalogs/produtos/{produto_ref}/capture-groups)."""
        return await self._request("GET", f"/v1/catalogs/produtos/{produto_ref}/capture-groups")

    async def put_product_capture_groups(self, produto_ref: str, grupos: list[dict[str, Any]]) -> Any:
        """Associa grupos de captura a um produto no Pondaxis (PUT /v1/catalogs/produtos/{produto_ref}/capture-groups)."""
        return await self._request(
            "PUT",
            f"/v1/catalogs/produtos/{produto_ref}/capture-groups",
            json={"grupos": grupos},
        )


PondaxisClient = TaraClient
