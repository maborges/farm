from __future__ import annotations

import uuid
from time import perf_counter

from loguru import logger
from sqlalchemy import text

from core.exceptions import EntityNotFoundError
from events.base import DomainEvent, EventSubscriber, EventSubscriberResult
from events.registry import register_event_subscriber

from financeiro.comercializacao.service import ComercializacaoService
from integracoes.balanca.events import (
    BALANCA_COMPLETED_EVENT,
    BALANCA_ORDER_CANCELED_EVENT,
    BALANCA_ORDER_REOPENED_EVENT,
    completed_weighing_metadata,
    completed_weighing_weights,
)


@register_event_subscriber
class ComercializacaoBalancaEventSubscriber(EventSubscriber):
    """Reage a 'balanca.pesagem.concluida' quando origem_tipo=VENDA — grava o
    peso oficial medido na balança em ComercializacaoCommodity."""

    subscriber_name = "comercializacao-balanca"
    event_types = ("balanca.pesagem.concluida", BALANCA_COMPLETED_EVENT, BALANCA_ORDER_CANCELED_EVENT, BALANCA_ORDER_REOPENED_EVENT)

    async def handle(self, event: DomainEvent) -> EventSubscriberResult:
        started = perf_counter()

        metadata = completed_weighing_metadata(event)
        if metadata.get("origem_tipo") != "VENDA":
            return self._result(event, "ignored", started, ignored=1, reason="origem_tipo != VENDA")

        origem_id = metadata.get("origem_id")
        if not origem_id:
            return self._result(event, "ignored", started, ignored=1, reason="sem origem_id")

        if self.session is None:
            raise ValueError("session must be provided for ComercializacaoBalancaEventSubscriber")

        await self._set_rls_context(event)

        svc = ComercializacaoService(self.session, event.tenant_id)
        ordem_id = metadata.get("ordem_pesagem_id") or (
            str(event.entity_id) if event.event_type == BALANCA_ORDER_CANCELED_EVENT and event.entity_id else None
        )
        if event.event_type == BALANCA_ORDER_REOPENED_EVENT:
            if not ordem_id:
                return self._result(event, "ignored", started, ignored=1, reason="sem ordem_pesagem_id")
            try:
                await svc.registrar_reabertura_balanca(uuid.UUID(origem_id), str(ordem_id),
                    str(event.event_id), int(metadata.get("reabertura_versao") or 0))
            except EntityNotFoundError:
                return self._result(event, "ignored", started, ignored=1, reason="comercialização não encontrada")
            return self._result(event, "processed", started, updated=1)
        if event.event_type == BALANCA_ORDER_CANCELED_EVENT:
            if not ordem_id:
                return self._result(event, "failed", started, errors=1, reason="cancelamento sem ordem_pesagem_id")
            try:
                await svc.registrar_cancelamento_balanca(
                    uuid.UUID(origem_id), str(ordem_id), (metadata.get("payload") or {}).get("motivo")
                )
            except EntityNotFoundError:
                return self._result(event, "ignored", started, ignored=1, reason="comercialização não encontrada")
            return self._result(event, "processed", started, updated=1)

        try:
            peso_bruto, peso_tara, peso_liquido = completed_weighing_weights(metadata)
        except (KeyError, ValueError, ArithmeticError) as exc:
            return self._result(event, "failed", started, errors=1, reason=f"payload inválido: {exc}")

        try:
            await svc.registrar_peso_balanca(
                uuid.UUID(origem_id),
                float(peso_bruto),
                float(peso_tara) if peso_tara is not None else None,
                float(peso_liquido),
                str(ordem_id) if ordem_id else None,
                metadata.get("dados_captura") or {},
            )
        except EntityNotFoundError:
            return self._result(event, "ignored", started, ignored=1, reason="comercialização não encontrada")

        return self._result(event, "processed", started, updated=1)

    async def _set_rls_context(self, event: DomainEvent) -> None:
        if self.session is None:
            return
        await self.session.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": str(event.tenant_id)},
        )

    def _result(
        self,
        event: DomainEvent,
        status: str,
        started: float,
        *,
        updated: int = 0,
        ignored: int = 0,
        errors: int = 0,
        reason: str | None = None,
    ) -> EventSubscriberResult:
        duration_ms = int((perf_counter() - started) * 1000)
        metadata = {"outcome": status}
        if reason:
            metadata["reason"] = reason
        logger.bind(
            component="comercializacao_balanca_event_subscriber",
            event_id=str(event.event_id),
            event_type=event.event_type,
            tenant_id=str(event.tenant_id),
            entity_id=str(event.entity_id) if event.entity_id else None,
            outcome=status,
            duration_ms=duration_ms,
        ).info("comercializacao_balanca_event_subscriber_finished")
        return EventSubscriberResult(
            event_id=event.event_id,
            event_type=event.event_type,
            subscriber_name=self.subscriber_name,
            status=status,
            updated=updated,
            ignored=ignored,
            errors=errors,
            duration_ms=duration_ms,
            metadata=metadata,
        )
