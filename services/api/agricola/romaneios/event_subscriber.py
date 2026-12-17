from __future__ import annotations

import uuid
from time import perf_counter

from loguru import logger
from sqlalchemy import text

from core.exceptions import EntityNotFoundError, BusinessRuleError
from events.base import DomainEvent, EventSubscriber, EventSubscriberResult
from events.registry import register_event_subscriber

from agricola.romaneios.service import RomaneioService
from integracoes.balanca.events import (
    BALANCA_COMPLETED_EVENT,
    BALANCA_ORDER_CANCELED_EVENT,
    BALANCA_ORDER_REOPENED_EVENT,
    BALANCA_STEP_REGISTERED_EVENT,
    completed_weighing_metadata,
    completed_weighing_weights,
)


@register_event_subscriber
class RomaneioBalancaEventSubscriber(EventSubscriber):
    """Reage a 'balanca.pesagem.concluida' quando origem_tipo=COLHEITA — atualiza
    peso_bruto_kg/tara_kg do romaneio com o valor oficial medido na balança.
    A Balança não conhece este módulo; o vínculo é só por origem_tipo/origem_id."""

    subscriber_name = "romaneios-balanca"
    event_types = (
        "balanca.pesagem.concluida",
        BALANCA_COMPLETED_EVENT,
        BALANCA_ORDER_CANCELED_EVENT,
        BALANCA_ORDER_REOPENED_EVENT,
        "balanca.pesagem.etapa_registrada",
        BALANCA_STEP_REGISTERED_EVENT,
    )

    async def handle(self, event: DomainEvent) -> EventSubscriberResult:
        started = perf_counter()

        metadata = completed_weighing_metadata(event)
        if metadata.get("origem_tipo") != "COLHEITA":
            return self._result(event, "ignored", started, ignored=1, reason="origem_tipo != COLHEITA")

        origem_id = metadata.get("origem_id")
        if not origem_id:
            return self._result(event, "ignored", started, ignored=1, reason="sem origem_id")

        if self.session is None:
            raise ValueError("session must be provided for RomaneioBalancaEventSubscriber")

        await self._set_rls_context(event)
        svc = RomaneioService(self.session, event.tenant_id)
        dados_captura = metadata.get("dados_captura") or {}
        is_step_event = event.event_type in ("balanca.pesagem.etapa_registrada", BALANCA_STEP_REGISTERED_EVENT)
        order_id = metadata.get("ordem_pesagem_id") or (
            str(event.entity_id) if event.event_type == BALANCA_ORDER_CANCELED_EVENT and event.entity_id else None
        )

        if event.event_type == BALANCA_ORDER_REOPENED_EVENT:
            if not order_id:
                return self._result(event, "ignored", started, ignored=1, reason="sem ordem_pesagem_id")
            try:
                await svc.registrar_reabertura_balanca(uuid.UUID(origem_id), str(order_id),
                    str(event.event_id), int(metadata.get("reabertura_versao") or 0))
            except EntityNotFoundError:
                return self._result(event, "ignored", started, ignored=1, reason="romaneio não encontrado")
            return self._result(event, "processed", started, updated=1)

        if event.event_type == BALANCA_ORDER_CANCELED_EVENT:
            if not order_id:
                return self._result(event, "failed", started, errors=1, reason="cancelamento sem ordem_pesagem_id")
            try:
                await svc.registrar_cancelamento_balanca(
                    uuid.UUID(origem_id), str(order_id), (metadata.get("payload") or {}).get("motivo")
                )
            except EntityNotFoundError:
                return self._result(event, "ignored", started, ignored=1, reason="romaneio não encontrado")
            return self._result(event, "processed", started, updated=1)

        if is_step_event:
            if not isinstance(dados_captura, dict) or not dados_captura:
                return self._result(event, "ignored", started, ignored=1, reason="etapa sem dados_captura")
            try:
                await svc.aplicar_dados_captura_balanca(uuid.UUID(origem_id), dados_captura, ordem_pesagem_id=order_id, etapa=metadata.get("etapa") or "INTERMEDIARIA")
            except EntityNotFoundError:
                return self._result(event, "ignored", started, ignored=1, reason="romaneio não encontrado")
            except BusinessRuleError as exc:
                return self._result(event, "failed", started, errors=1, reason=str(exc))
            return self._result(event, "processed", started, updated=1)

        try:
            peso_bruto, peso_tara, peso_liquido = completed_weighing_weights(metadata)
        except (KeyError, ValueError, ArithmeticError) as exc:
            return self._result(event, "failed", started, errors=1, reason=f"payload inválido: {exc}")

        try:
            # Sem commit aqui de propósito — o relay (outbox_relay.run_once) comita
            # tudo junto no final (atualização do romaneio + status do outbox na
            # mesma transação). Commitar aqui no meio corrompe a transação do relay.
            await svc.aplicar_dados_captura_balanca(
                uuid.UUID(origem_id),
                dados_captura if isinstance(dados_captura, dict) else {},
                peso_bruto_kg=float(peso_bruto),
                tara_kg=float(peso_tara) if peso_tara is not None else None,
                peso_liquido_kg=float(peso_liquido), ordem_pesagem_id=order_id,
            )
        except EntityNotFoundError:
            return self._result(event, "ignored", started, ignored=1, reason="romaneio não encontrado")
        except BusinessRuleError as exc:
            return self._result(event, "failed", started, errors=1, reason=str(exc))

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
            component="romaneio_balanca_event_subscriber",
            event_id=str(event.event_id),
            event_type=event.event_type,
            tenant_id=str(event.tenant_id),
            entity_id=str(event.entity_id) if event.entity_id else None,
            outcome=status,
            duration_ms=duration_ms,
        ).info("romaneio_balanca_event_subscriber_finished")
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
