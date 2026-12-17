import uuid
from uuid import UUID
from datetime import date
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from core.exceptions import BusinessRuleError, EntityNotFoundError
from core.base_service import BaseService

from sqlalchemy import func
from agricola.romaneios.models import RomaneioColheita
from agricola.romaneios.schemas import (
    RomaneioColheitaCreate, RomaneioColheitaUpdate, RomaneioKPIs, ColheitaPendenteRomaneio,
    SolicitarPesagemBalancaRequest,
)
from agricola.qualidade_resolver import resolver_qualidade_efetiva

async def resolver_contexto_romaneio(
    session: AsyncSession,
    tenant_id: UUID,
    romaneio: RomaneioColheita,
) -> dict:
    """Resolve safra, cultivo, commodity e descrição para contexto de ordem de pesagem."""
    from core.cadastros.commodities.models import Commodity
    from core.cadastros.propriedades.models import AreaRural
    from agricola.cultivos.models import Cultivo, CultivoArea
    from agricola.safras.models import Safra

    safra = await session.get(Safra, romaneio.safra_id) if romaneio.safra_id else None
    safra_nome = safra.ano_safra if safra else None
    talhao = await session.get(AreaRural, romaneio.talhao_id) if romaneio.talhao_id else None
    talhao_nome = talhao.nome if talhao else None

    cultivo = await session.get(Cultivo, romaneio.cultivo_id) if romaneio.cultivo_id else None
    if cultivo is None and romaneio.safra_id and romaneio.talhao_id:
        stmt_cultivo = (
            select(Cultivo)
            .join(CultivoArea, CultivoArea.cultivo_id == Cultivo.id)
            .where(
                Cultivo.tenant_id == tenant_id,
                Cultivo.safra_id == romaneio.safra_id,
                CultivoArea.area_id == romaneio.talhao_id,
            )
            .limit(1)
        )
        cultivo = (await session.execute(stmt_cultivo)).scalar_one_or_none()

    commodity_id = romaneio.commodity_id or (cultivo.commodity_id if cultivo else None)
    commodity = await session.get(Commodity, commodity_id) if commodity_id else None

    commodity_nome = (
        commodity.nome
        if commodity
        else (
            (cultivo.cultura if cultivo and cultivo.cultura else None)
            or (safra.cultura if safra and safra.cultura else None)
        )
    )
    produto_nome = (commodity.descricao or commodity.nome) if commodity else commodity_nome
    commodity_codigo = commodity.codigo if commodity else None

    partes_descricao = [
        f"Romaneio {romaneio.numero_romaneio}" if romaneio.numero_romaneio else "Romaneio de Colheita"
    ]
    if safra_nome:
        partes_descricao.append(f"Safra {safra_nome}")
    if commodity_nome or produto_nome:
        partes_descricao.append(commodity_nome or produto_nome)

    return {
        "descricao": " · ".join(partes_descricao),
        "numero_romaneio": romaneio.numero_romaneio,
        "safra_nome": safra_nome,
        "talhao_nome": talhao_nome,
        "commodity_nome": commodity_nome,
        "commodity_codigo": commodity_codigo,
        "produto_nome": produto_nome,
        "commodity": commodity,
        "commodity_id": commodity_id,
    }


class RomaneioService(BaseService[RomaneioColheita]):
    def __init__(self, session: AsyncSession, tenant_id: UUID):
        super().__init__(RomaneioColheita, session, tenant_id)

    # Parâmetros de qualidade por cultura (umidade padrão MAPA, impureza padrão, saca kg)
    # Fallback para commodities sem parâmetros configurados
    _PARAMS_CULTURA = {
        "Café":    {"umidade_padrao": 12.0, "impureza_padrao": 1.0, "saca_kg": 60.0},
        "Soja":    {"umidade_padrao": 14.0, "impureza_padrao": 1.0, "saca_kg": 60.0},
        "Milho":   {"umidade_padrao": 14.0, "impureza_padrao": 1.0, "saca_kg": 60.0},
        "Trigo":   {"umidade_padrao": 13.0, "impureza_padrao": 1.0, "saca_kg": 60.0},
        "Algodão": {"umidade_padrao": 8.0,  "impureza_padrao": 3.0, "saca_kg": 15.0},
        "Arroz":   {"umidade_padrao": 13.0, "impureza_padrao": 1.0, "saca_kg": 50.0},
        "Feijão":  {"umidade_padrao": 13.0, "impureza_padrao": 1.0, "saca_kg": 60.0},
    }
    _PARAMS_DEFAULT = {"umidade_padrao": 14.0, "impureza_padrao": 1.0, "saca_kg": 60.0}

    def _params_para_cultura(self, cultura: str | None) -> dict:
        if not cultura:
            return self._PARAMS_DEFAULT
        for key, params in self._PARAMS_CULTURA.items():
            if cultura.lower().startswith(key.lower()):
                return params
        return self._PARAMS_DEFAULT

    async def _params_da_safra(self, safra_obj) -> dict:
        """Busca parâmetros de qualidade da Commodity vinculada à safra.

        Prioridade:
        1. Commodity.umidade_padrao_pct e commodity.impureza_padrao_pct (se configurados)
        2. Fallback por cultura do sistema (dicionário hardcoded)
        3. Peso da saca vem de commodity.peso_unidade (se disponível)
        """
        fallback = self._params_para_cultura(safra_obj.cultura if safra_obj else None)

        # Safra não tem mais commodity_id próprio (campo migrou para Cultivo);
        # getattr evita AttributeError quando safra_obj não carrega esse atributo.
        commodity_id = getattr(safra_obj, "commodity_id", None) if safra_obj else None
        if commodity_id:
            from core.cadastros.commodities.models import Commodity
            commodity = await self.session.get(Commodity, commodity_id)
            if commodity:
                return {
                    "umidade_padrao": float(commodity.umidade_padrao_pct or fallback["umidade_padrao"]),
                    "impureza_padrao": float(commodity.impureza_padrao_pct or fallback["impureza_padrao"]),
                    "saca_kg": float(commodity.peso_unidade or 60.0),
                }
        return fallback

    def _calcular_peso_padrao(
        self,
        peso_liquido: float,
        umidade_entrada: float | None,
        impureza_entrada: float | None,
        params: dict,
    ) -> tuple[float, float, float, float]:
        """
        Retorna (desc_umidade_kg, desc_impureza_kg, peso_padrao_kg, sacas).

        Fórmula padrão MAPA (aplicável a todas as culturas):
            peso_seco = peso_liquido × (100 - umidade_entrada) / (100 - umidade_padrao)
        Em seguida desconta impureza acima do padrão:
            peso_padrao = peso_seco × (100 - impureza_entrada) / (100 - impureza_padrao)
        """
        u_entrada = umidade_entrada if umidade_entrada is not None else params["umidade_padrao"]
        i_entrada = impureza_entrada if impureza_entrada is not None else params["impureza_padrao"]
        u_padrao = params["umidade_padrao"]
        i_padrao = params["impureza_padrao"]
        saca_kg = params["saca_kg"]

        # Corrige umidade (fórmula MAPA — válida para qualquer faixa, inclusive café cereja)
        if u_entrada > u_padrao:
            peso_seco = peso_liquido * (100.0 - u_entrada) / (100.0 - u_padrao)
        else:
            peso_seco = peso_liquido  # não há bonificação por umidade abaixo do padrão
        desc_umidade = peso_liquido - peso_seco

        # Corrige impureza
        if i_entrada > i_padrao:
            peso_padrao = peso_seco * (100.0 - i_entrada) / (100.0 - i_padrao)
        else:
            peso_padrao = peso_seco
        desc_impureza = peso_seco - peso_padrao

        sacas = peso_padrao / saca_kg
        return desc_umidade, desc_impureza, peso_padrao, sacas

    async def criar(self, dados: RomaneioColheitaCreate) -> RomaneioColheita:
        dados_dict = dados.model_dump()
        if not dados_dict.get("numero_romaneio"):
            from core.services.sequencial_service import SequencialService

            dados_dict["numero_romaneio"] = await SequencialService(
                self.session, self.tenant_id
            ).proximo_numero("romaneio_colheita")

        # 1. Busca safra e commodity — sempre com filtro de tenant (nunca .get() puro
        # por PK, que vazaria dados de outro tenant caso o id exista globalmente).
        from agricola.safras.models import Safra as SafraModel
        safra_obj = await self.session.get(SafraModel, dados.safra_id)
        if safra_obj is None or safra_obj.tenant_id != self.tenant_id:
            raise EntityNotFoundError(f"Safra {dados.safra_id} não encontrada.")
        params = await self._params_da_safra(safra_obj)

        # Deriva commodity_id do cultivo (se informado) ou da safra (se não informado)
        if dados.cultivo_id and not dados_dict.get("commodity_id"):
            from agricola.cultivos.models import Cultivo as CultivoModel
            cultivo_obj = await self.session.get(CultivoModel, dados.cultivo_id)
            if cultivo_obj is not None and cultivo_obj.tenant_id == self.tenant_id and cultivo_obj.commodity_id:
                dados_dict["commodity_id"] = cultivo_obj.commodity_id

        safra_commodity_id = getattr(safra_obj, "commodity_id", None) if safra_obj else None
        if safra_commodity_id:
            dados_dict.setdefault("commodity_id", safra_commodity_id)

        # 2. Calcular o peso líquido bruto
        peso_bruto = dados_dict.get('peso_bruto_kg', 0)
        tara = float(dados_dict.get('tara_kg') or 0)
        peso_liquido = peso_bruto - tara
        dados_dict['peso_liquido_kg'] = peso_liquido

        if peso_liquido < 0:
            raise BusinessRuleError("Peso líquido não pode ser negativo.")

        # 3. Descontos por umidade e impureza (fórmula MAPA por cultura)
        desc_umidade, desc_impureza, peso_padrao, sacas = self._calcular_peso_padrao(
            peso_liquido,
            dados_dict.get('umidade_pct'),
            dados_dict.get('impureza_pct'),
            params,
        )
        dados_dict['desconto_umidade_kg'] = round(desc_umidade, 3)
        dados_dict['desconto_impureza_kg'] = round(desc_impureza, 3)
        dados_dict['peso_liquido_padrao_kg'] = round(peso_padrao, 3)

        # 4. Converter para sacas
        sacas = round(sacas, 3)
        dados_dict['sacas_60kg'] = sacas

        # 5. Calcular Receita Prevista se preço informado
        preco = dados_dict.get('preco_saca')
        if preco:
            dados_dict['receita_total'] = sacas * preco
            
        # 5. Produtividade sc/ha: busca área do talhão em SafraTalhao ou AreaRural
        from agricola.safras.models import SafraTalhao
        from core.cadastros.propriedades.models import AreaRural
        area_ha = None
        stmt_st = select(SafraTalhao.area_ha).where(
            SafraTalhao.safra_id == dados.safra_id,
            SafraTalhao.area_id == dados.talhao_id,
        )
        area_ha = (await self.session.execute(stmt_st)).scalar()
        if not area_ha:
            stmt_ar = select(func.coalesce(AreaRural.area_hectares, AreaRural.area_hectares_manual)).where(
                AreaRural.id == dados.talhao_id
            )
            area_ha = (await self.session.execute(stmt_ar)).scalar()
        if area_ha and float(area_ha) > 0:
            dados_dict["produtividade_sc_ha"] = sacas / float(area_ha)

        romaneio = await super().create(dados_dict)

        # ── Cria ProdutoColhido automaticamente (rastreabilidade) ─────
        if romaneio.commodity_id:
            from agricola.colheita.models import ProdutoColhido
            from core.cadastros.commodities.models import Commodity
            from agricola.custos.service import calcular_custo_unitario_snapshot

            commodity = await self.session.get(Commodity, romaneio.commodity_id)
            unidade = commodity.unidade_padrao if commodity else "SACA_60KG"
            qualidade = resolver_qualidade_efetiva(romaneio=romaneio)
            custo_unitario_producao = await calcular_custo_unitario_snapshot(
                self.session,
                tenant_id=self.tenant_id,
                safra_id=dados.safra_id,
                talhao_id=dados.talhao_id,
                quantidade_lote=dados_dict.get("sacas_60kg") or 0,
                data_referencia=dados.data_colheita,
            )

            produto_colhido = ProdutoColhido(
                tenant_id=self.tenant_id,
                safra_id=dados.safra_id,
                talhao_id=dados.talhao_id,
                romaneio_id=romaneio.id,
                commodity_id=romaneio.commodity_id,
                qualidade_laudo_id=qualidade.qualidade_laudo_id,
                qualidade_status=qualidade.qualidade_status,
                quantidade=dados_dict.get("sacas_60kg") or 0,
                unidade=unidade,
                peso_liquido_kg=dados_dict.get("peso_liquido_padrao_kg") or romaneio.peso_liquido_kg or 0,
                peso_desconto_qualidade_kg=dados_dict.get("peso_desconto_qualidade_kg") or qualidade.peso_desconto_qualidade_kg,
                peso_liquido_comercial_kg=dados_dict.get("peso_liquido_comercial_kg") or qualidade.peso_liquido_comercial_kg,
                umidade_pct=dados_dict.get("umidade_pct"),
                impureza_pct=dados_dict.get("impureza_pct"),
                avariados_pct=dados_dict.get("avariados_pct"),
                destino=dados_dict.get("destino"),
                armazem_id=dados_dict.get("armazem_id"),
                data_entrada=dados.data_colheita,
                status="ARMAZENADO",
                custo_unitario_producao=custo_unitario_producao,
            )
            self.session.add(produto_colhido)

        # ── Integração com Financeiro: Receita de Venda de Grãos ──────────
        receita_total = dados_dict.get("receita_total") or 0.0
        if receita_total > 0:
            # Compatibilidade legada. Não usar romaneio como fonte canônica de
            # receita em novos fluxos; a fonte oficial permanece sendo Receita.
            from financeiro.models.receita import Receita
            from financeiro.models.plano_conta import PlanoConta
            from core.cadastros.propriedades.models import AreaRural
            from agricola.safras.models import Safra

            stmt_talhao = select(AreaRural.unidade_produtiva_id).where(AreaRural.id == dados.talhao_id)
            unidade_produtiva_id = (await self.session.execute(stmt_talhao)).scalar()

            stmt_pc = (
                select(PlanoConta.id)
                .where(
                    PlanoConta.tenant_id == self.tenant_id,
                    PlanoConta.categoria_rfb == "RECEITA_ATIVIDADE",
                    PlanoConta.natureza == "ANALITICA",
                    PlanoConta.ativo == True,
                )
                .limit(1)
            )
            plano_id = (await self.session.execute(stmt_pc)).scalar()

            if plano_id and unidade_produtiva_id:
                stmt_safra = select(Safra.cultura, Safra.ano_safra).where(
                    Safra.id == dados.safra_id
                )
                safra_row = (await self.session.execute(stmt_safra)).first()
                descricao = (
                    f"Venda de grãos — {safra_row.cultura} {safra_row.ano_safra}"
                    if safra_row
                    else "Venda de grãos — Romaneio de Colheita"
                )
                rec = Receita(
                    id=uuid.uuid4(),
                    tenant_id=self.tenant_id,
                    unidade_produtiva_id=unidade_produtiva_id,
                    plano_conta_id=plano_id,
                    descricao=descricao,
                    valor_total=float(receita_total),
                    data_emissao=dados.data_colheita,
                    data_vencimento=dados.data_colheita,
                    data_recebimento=dados.data_colheita,
                    status="RECEBIDO",
                    origem_id=romaneio.id,
                    origem_tipo="ROMANEIO_COLHEITA",
                )
                self.session.add(rec)

        await self.session.commit()
        await self.session.refresh(romaneio)
        return romaneio

    def _recalcular(self, d: dict, params: dict | None = None) -> dict:
        """Recalcula campos derivados usando fórmula MAPA por cultura."""
        if params is None:
            params = self._PARAMS_DEFAULT
        peso_bruto = float(d.get("peso_bruto_kg") or 0)
        tara = float(d.get("tara_kg") or 0)
        peso_liquido = float(d["peso_liquido_kg"]) if d.get("peso_liquido_kg") is not None else peso_bruto - tara
        if peso_liquido < 0:
            raise BusinessRuleError("Peso líquido não pode ser negativo.")
        d["peso_liquido_kg"] = peso_liquido

        desc_umidade, desc_impureza, peso_padrao, sacas = self._calcular_peso_padrao(
            peso_liquido, d.get("umidade_pct"), d.get("impureza_pct"), params
        )
        d["desconto_umidade_kg"] = round(desc_umidade, 3)
        d["desconto_impureza_kg"] = round(desc_impureza, 3)
        d["peso_liquido_padrao_kg"] = round(peso_padrao, 3)
        d["sacas_60kg"] = round(sacas, 3)
        preco = d.get("preco_saca")
        if preco:
            d["receita_total"] = round(sacas * float(preco), 2)
        return d

    async def atualizar(self, id: UUID, dados: RomaneioColheitaUpdate) -> RomaneioColheita:
        romaneio = await self.get_or_fail(id)
        patch = dados.model_dump(exclude_unset=True)

        peso_fields = {"peso_bruto_kg", "tara_kg", "umidade_pct", "impureza_pct"}
        if patch.keys() & peso_fields:
            # Busca parâmetros do Commodity vinculado à safra (fallback: dict por cultura)
            from agricola.safras.models import Safra as SafraModel
            safra_obj = await self.session.get(SafraModel, romaneio.safra_id)
            params = await self._params_da_safra(safra_obj)

            merged = {
                "peso_bruto_kg": romaneio.peso_bruto_kg,
                "tara_kg": romaneio.tara_kg or 0,
                "umidade_pct": romaneio.umidade_pct,
                "impureza_pct": romaneio.impureza_pct,
                "preco_saca": romaneio.preco_saca,
            }
            merged.update(patch)
            patch = self._recalcular(merged, params)

        updated = await self.update(id, patch)
        return updated

    async def aplicar_dados_captura_balanca(
        self,
        id: UUID,
        dados_captura: dict,
        *,
        peso_bruto_kg: float | None = None,
        tara_kg: float | None = None,
        peso_liquido_kg: float | None = None,
        ordem_pesagem_id: str | None = None,
        etapa: str | None = None,
    ) -> RomaneioColheita:
        """Persiste peso e dados_captura brutos da balança no romaneio (sem aplicar descontos de negócio)."""
        from operacional.services.classificacao_captura_service import mesclar_dados_captura

        romaneio = (await self.session.execute(select(RomaneioColheita).where(
            RomaneioColheita.id == id, RomaneioColheita.tenant_id == self.tenant_id
        ).with_for_update())).scalar_one_or_none()
        if romaneio is None:
            raise EntityNotFoundError(f"Romaneio {id} não encontrado.")
        captures = dict(romaneio.dados_captura_json or {})
        by_order = dict(captures.get("balanca_ordens") or {})
        ordem_key = str(ordem_pesagem_id) if ordem_pesagem_id else None
        if ordem_key and by_order.get(ordem_key, {}).get("status") in {"CONCLUIDA", "CANCELADA"}:
            return romaneio
        merged_captura = mesclar_dados_captura(getattr(romaneio, "dados_captura_json", None), dados_captura)

        update_kwargs: dict = {"dados_captura_json": merged_captura}
        if ordem_key:
            order_data = dict(by_order.get(ordem_key) or {})
            order_data[etapa or "FECHAMENTO"] = dados_captura
            order_data["status"] = "CONCLUIDA"
            by_order[ordem_key] = order_data
            update_kwargs["dados_captura_json"] = {**merged_captura, "balanca_ordens": by_order}
        if peso_bruto_kg is not None:
            update_kwargs["peso_bruto_kg"] = peso_bruto_kg
        if tara_kg is not None:
            update_kwargs["tara_kg"] = tara_kg
        if peso_liquido_kg is not None:
            update_kwargs["peso_liquido_kg"] = peso_liquido_kg

        return await self.atualizar(id, RomaneioColheitaUpdate(**update_kwargs))

    async def registrar_cancelamento_balanca(self, id: UUID, ordem_pesagem_id: str, motivo: str | None = None) -> None:
        romaneio = (await self.session.execute(select(RomaneioColheita).where(
            RomaneioColheita.id == id, RomaneioColheita.tenant_id == self.tenant_id
        ).with_for_update())).scalar_one_or_none()
        if romaneio is None:
            raise EntityNotFoundError(f"Romaneio {id} não encontrado.")
        captures = dict(romaneio.dados_captura_json or {})
        orders = dict(captures.get("balanca_ordens") or {})
        current = dict(orders.get(str(ordem_pesagem_id)) or {})
        current.update({"status": "CANCELADA", "motivo": motivo})
        orders[str(ordem_pesagem_id)] = current
        romaneio.dados_captura_json = {**captures, "balanca_ordens": orders}
        await self.session.flush()

    async def registrar_reabertura_balanca(self, id: UUID, ordem_pesagem_id: str, event_id: str, versao: int) -> None:
        romaneio = (await self.session.execute(select(RomaneioColheita).where(
            RomaneioColheita.id == id, RomaneioColheita.tenant_id == self.tenant_id
        ).with_for_update())).scalar_one_or_none()
        if romaneio is None:
            raise EntityNotFoundError(f"Romaneio {id} não encontrado.")
        captures = dict(romaneio.dados_captura_json or {})
        orders = dict(captures.get("balanca_ordens") or {})
        order = dict(orders.get(str(ordem_pesagem_id)) or {})
        if event_id in order.get("reabertura_event_ids", []) or versao <= int(order.get("reabertura_versao") or 0):
            return
        order.update({"status": "PENDENTE", "reabertura_versao": versao,
                      "reabertura_event_ids": [*order.get("reabertura_event_ids", []), event_id]})
        orders[str(ordem_pesagem_id)] = order
        romaneio.dados_captura_json = {**captures, "balanca_ordens": orders}
        await self.session.flush()

    async def solicitar_pesagem_balanca(self, romaneio_id: UUID, dados: SolicitarPesagemBalancaRequest):
        """Solicita pesagem oficial na Balança para este romaneio — módulo
        desacoplado, chamado só por referência (origem_tipo/origem_id). Quando
        a estação concluir, `agricola.romaneios.event_subscriber` atualiza
        peso_bruto_kg/tara_kg deste romaneio a partir do evento publicado."""
        romaneio = await self.get_or_fail(romaneio_id)
        romaneio_id_ref = romaneio.id
        ctx_romaneio = await resolver_contexto_romaneio(self.session, self.tenant_id, romaneio)
        commodity_id = ctx_romaneio["commodity_id"]
        commodity = ctx_romaneio["commodity"]
        numero_romaneio = ctx_romaneio["numero_romaneio"]
        safra_nome = ctx_romaneio["safra_nome"]
        produto_nome = ctx_romaneio["produto_nome"]
        commodity_nome = ctx_romaneio["commodity_nome"]
        commodity_codigo = ctx_romaneio["commodity_codigo"]
        descricao_ordem = ctx_romaneio["descricao"]

        from integracoes.tara.configuracao_pesagem_service import resolver_configuracao_pesagem
        from integracoes.tara.grupos_captura_service import resolver_campos_captura_para_commodities
        from integracoes.tara.schemas import TaraOrderCreate
        from integracoes.tara.service import resolve_client
        from integracoes.tara.client import TaraApiError
        from integracoes.tara.product_context import product_reference
        from integracoes.tara.product_context import merge_order_context

        cfg = await resolver_configuracao_pesagem(
            self.session, self.tenant_id, "COMMODITY", commodity_id, "ENTRADA"
        )
        tipo_pesagem = dados.tipo_pesagem or cfg["tipo_pesagem"]
        campos_captura = (
            await resolver_campos_captura_para_commodities(
                self.session,
                self.tenant_id,
                [commodity_id],
                direcao="ENTRADA",
                tipo_pesagem=tipo_pesagem,
            )
            if commodity_id
            else []
        )
        product_context = (
            product_reference(commodity.id, commodity.codigo, commodity.descricao or commodity.nome)
            if commodity
            else {}
        )
        contexto_ordem = {
            "descricao": descricao_ordem,
            "placa": dados.placa,
            "motorista": dados.motorista,
            "numero_romaneio": numero_romaneio,
            "direcao": "ENTRADA",
            "talhao_nome": ctx_romaneio["talhao_nome"],
            "produto_nome": produto_nome,
            "commodity_nome": commodity_nome,
            "commodity_codigo": commodity_codigo,
            "safra_nome": safra_nome,
            **product_context,
            **({"campos_captura": campos_captura} if campos_captura else {}),
        }

        client = await resolve_client(self.session, str(self.tenant_id))
        external_reference = f"agricola:romaneio:{romaneio_id_ref}"
        ordem_existente = await client.find_order_by_external_reference(external_reference)
        if ordem_existente is not None:
            status_existente = self._status_ordem_balanca(ordem_existente)
            if status_existente != "PENDENTE":
                raise TaraApiError(
                    409,
                    "O reenvio só é permitido quando a solicitação estiver PENDENTE. "
                    f"Status atual: {status_existente or 'desconhecido'}.",
                )
            return await client.update_order(
                str(ordem_existente["id"]),
                {"contexto": merge_order_context(ordem_existente.get("contexto"), contexto_ordem)},
            )

        ordem = await client.create_order(
            TaraOrderCreate(
                client_system="deepfarms",
                client_tenant_id=str(self.tenant_id),
                external_reference=external_reference,
                correlation_id=f"romaneio-pesagem:{romaneio_id_ref}",
                subject_type=dados.subject_type,
                tipo_pesagem=tipo_pesagem,
                natureza_operacao="RECEBIMENTO" if tipo_pesagem == "MULTIPLA" else None,
                modalidade="MULTIPLA" if tipo_pesagem == "MULTIPLA" else None,
                contexto=contexto_ordem,
            ).model_dump(mode="json", exclude_none=True),
        )
        return ordem

    @staticmethod
    def _status_ordem_balanca(ordem: dict) -> str:
        """Extrai o status da ordem em respostas diretas ou envelopadas."""
        for chave in ("order", "data", "item"):
            if isinstance(ordem.get(chave), dict):
                ordem = ordem[chave]
                break
        return str(ordem.get("status") or "").strip().upper()

    async def listar_pendentes_de_romaneio(self, safra_id: UUID | None = None) -> list[ColheitaPendenteRomaneio]:
        """Tarefas de campo de colheita já concluídas que ainda não têm
        romaneio lançado (RomaneioColheita.tarefa_campo_id vinculado)."""
        from campo.models import TarefaCampo
        from agricola.tarefas.models import SafraTarefa
        from core.cadastros.propriedades.models import AreaRural

        stmt = (
            select(
                TarefaCampo.id,
                SafraTarefa.safra_id,
                TarefaCampo.area_rural_id,
                AreaRural.nome,
                TarefaCampo.concluida_em,
            )
            .outerjoin(SafraTarefa, SafraTarefa.id == TarefaCampo.safra_tarefa_id)
            .outerjoin(AreaRural, AreaRural.id == TarefaCampo.area_rural_id)
            .outerjoin(RomaneioColheita, RomaneioColheita.tarefa_campo_id == TarefaCampo.id)
            .where(
                TarefaCampo.tenant_id == self.tenant_id,
                TarefaCampo.type == "COLHEITA_REGISTRO",
                TarefaCampo.status_execucao == "CONCLUIDA",
                RomaneioColheita.id.is_(None),
            )
        )
        if safra_id:
            stmt = stmt.where(SafraTarefa.safra_id == safra_id)
        stmt = stmt.order_by(TarefaCampo.concluida_em.desc())

        rows = (await self.session.execute(stmt)).all()
        return [
            ColheitaPendenteRomaneio(
                tarefa_campo_id=row.id,
                safra_id=row.safra_id,
                talhao_id=row.area_rural_id,
                talhao_nome=row.nome,
                concluida_em=row.concluida_em,
            )
            for row in rows
        ]

    async def kpis_safra(self, safra_id: UUID | None = None, unidade_produtiva_id: UUID | None = None) -> RomaneioKPIs:
        filters = [RomaneioColheita.tenant_id == self.tenant_id]
        if safra_id:
            filters.append(RomaneioColheita.safra_id == safra_id)
        if unidade_produtiva_id:
            filters.append(RomaneioColheita.production_unit_id == unidade_produtiva_id)

        stmt = select(
            func.count(RomaneioColheita.id),
            func.coalesce(func.sum(RomaneioColheita.sacas_60kg), 0),
            func.coalesce(func.sum(RomaneioColheita.receita_total), 0),
        ).where(*filters)
        row = (await self.session.execute(stmt)).first()
        total_romaneios, total_sacas, receita_total = row

        # Produtividade média: soma sacas / soma área dos talhões
        from agricola.safras.models import SafraTalhao
        area_filters = [SafraTalhao.tenant_id == self.tenant_id]
        if safra_id:
            area_filters.append(SafraTalhao.safra_id == safra_id)
        if unidade_produtiva_id:
            from core.cadastros.propriedades.models import AreaRural
            stmt_area = select(func.sum(SafraTalhao.area_ha)).join(
                AreaRural, SafraTalhao.area_id == AreaRural.id
            ).where(*area_filters, AreaRural.unidade_produtiva_id == unidade_produtiva_id)
        else:
            stmt_area = select(func.sum(SafraTalhao.area_ha)).where(*area_filters)

        area_total = (await self.session.execute(stmt_area)).scalar() or 0
        produtividade = float(total_sacas) / float(area_total) if area_total else None

        return RomaneioKPIs(
            total_romaneios=total_romaneios,
            total_sacas=float(total_sacas),
            receita_total=float(receita_total),
            produtividade_sc_ha=produtividade,
        )
