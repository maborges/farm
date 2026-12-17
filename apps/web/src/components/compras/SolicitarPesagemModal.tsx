"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Scale, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import {
  type SubjectTypePesagem,
  type TipoPesagemOrdem,
  TIPOS_PESAGEM_POR_DIRECAO,
} from "@/lib/pondaxis";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface ItemPreparo {
  item_id: string;
  produto_id: string;
  produto_nome: string;
  unidade: string;
  quantidade_solicitada: number;
  quantidade_recebida: number;
  saldo_pendente_unidade: number;
  saldo_pendente_kg: number | null;
  peso_pesado_kg: number;
  ordens_abertas: number;
  saldo_atendido: boolean;
  passa_pela_balanca: boolean;
  subject_type_padrao: SubjectTypePesagem;
  tipo_pesagem_padrao: TipoPesagemOrdem;
  configurado_para_direcao: boolean;
  pre_selecionado: boolean;
  prazo_entrega_dias?: number | null;
  data_pesagem_sugerida?: string | null;
}

interface PreparoPesagemResponse {
  pedido_id: string;
  pedido_numero?: string | null;
  itens: ItemPreparo[];
}

interface LinhaFracao {
  key: string;
  item_id: string;
  produto_nome: string;
  unidade: string;
  saldo_pendente_kg: number | null;
  saldo_atendido: boolean;
  configurado_para_direcao: boolean;
  prazo_entrega_dias?: number | null;
  selecionado: boolean;
  subject_type: SubjectTypePesagem;
  tipo_pesagem: TipoPesagemOrdem;
  placa: string;
  peso_previsto_kg: string;
  data_agendada: string;
  fracionado: boolean;
  salvar_como_padrao: boolean;
  eh_fracao_extra?: boolean;
}

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface Props {
  open: boolean;
  pedidoId: string | null;
  onOpenChange: (open: boolean) => void;
}

export function SolicitarPesagemModal({ open, pedidoId, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const [dataPrevisao, setDataPrevisao] = useState("");
  const [linhas, setLinhas] = useState<LinhaFracao[]>([]);

  const preparoQuery = useQuery<PreparoPesagemResponse>({
    queryKey: ["compras-preparar-pesagem", pedidoId],
    queryFn: () => apiFetch<PreparoPesagemResponse>(`/compras/pedidos/${pedidoId}/preparar-pesagem`),
    enabled: open && Boolean(pedidoId),
  });

  useEffect(() => {
    if (!preparoQuery.data?.itens) return;
    setLinhas(
      preparoQuery.data.itens.map((item) => ({
        key: item.item_id,
        item_id: item.item_id,
        produto_nome: item.produto_nome,
        unidade: item.unidade,
        saldo_pendente_kg: item.saldo_pendente_kg,
        saldo_atendido: item.saldo_atendido,
        configurado_para_direcao: item.configurado_para_direcao,
        prazo_entrega_dias: item.prazo_entrega_dias ?? null,
        selecionado: item.pre_selecionado,
        subject_type: item.subject_type_padrao,
        tipo_pesagem: item.tipo_pesagem_padrao,
        placa: "",
        peso_previsto_kg: "",
        data_agendada: toDatetimeLocalValue(item.data_pesagem_sugerida),
        fracionado: false,
        salvar_como_padrao: false,
      })),
    );
  }, [preparoQuery.data]);

  const enviarMutation = useMutation({
    mutationFn: () => {
      const selecionadas = linhas.filter((l) => l.selecionado);
      return apiFetch<{ ordens: { ordem_pesagem_id: string }[] }>(
        `/compras/pedidos/${pedidoId}/solicitar-pesagem-balanca`,
        {
          method: "POST",
          body: JSON.stringify({
            data_previsao_entrega: dataPrevisao ? new Date(dataPrevisao).toISOString() : undefined,
            itens: selecionadas.map((l) => ({
              item_id: l.item_id,
              subject_type: l.subject_type,
              tipo_pesagem: l.tipo_pesagem,
              placa: l.placa.trim() || undefined,
              peso_previsto_kg: l.peso_previsto_kg ? Number(l.peso_previsto_kg) : undefined,
              data_agendada: l.data_agendada ? new Date(l.data_agendada).toISOString() : undefined,
              fracionado: l.fracionado,
              salvar_como_padrao: l.salvar_como_padrao,
            })),
          }),
        },
      );
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["compras-pedidos"] });
      toast.success(`${res.ordens?.length || 1} solicitação(ões) de pesagem gerada(s)!`);
      setDataPrevisao("");
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Falha ao solicitar pesagem.");
    },
  });

  function updateLinha(key: string, patch: Partial<LinhaFracao>) {
    setLinhas((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function adicionarFracao(origem: LinhaFracao) {
    const novaKey = `${origem.item_id}-${Date.now()}`;
    setLinhas((prev) => {
      const idx = prev.findIndex((l) => l.key === origem.key);
      const nova: LinhaFracao = {
        ...origem,
        key: novaKey,
        selecionado: true,
        placa: "",
        peso_previsto_kg: "",
        fracionado: true,
        salvar_como_padrao: false,
        eh_fracao_extra: true,
      };
      const next = [...prev];
      next.splice(idx + 1, 0, nova);
      return next.map((l) => (l.item_id === origem.item_id ? { ...l, fracionado: true } : l));
    });
  }

  function removerFracao(key: string) {
    setLinhas((prev) => prev.filter((l) => l.key !== key));
  }

  const totalSelecionadas = linhas.filter((l) => l.selecionado).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Scale className="h-4 w-4 text-primary" />
            Confirmar Itens para Pesagem {preparoQuery.data?.pedido_numero ? `· Pedido ${preparoQuery.data.pedido_numero}` : ""}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3 max-h-[65vh] overflow-y-auto">
          <div className="max-w-xs space-y-1">
            <Label className="text-xs">Previsão de entrega (opcional)</Label>
            <Input
              type="datetime-local"
              className="h-8 text-xs rounded-sm"
              value={dataPrevisao}
              onChange={(e) => setDataPrevisao(e.target.value)}
            />
          </div>

          {preparoQuery.isLoading ? (
            <p className="text-xs text-muted-foreground">Carregando itens do pedido...</p>
          ) : (
            <div className="space-y-2">
              {linhas.map((linha) => (
                <div key={linha.key} className="rounded-sm border p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <Checkbox
                        checked={linha.selecionado}
                        onCheckedChange={(v) => updateLinha(linha.key, { selecionado: Boolean(v) })}
                      />
                      <span>{linha.produto_nome}</span>
                      {linha.eh_fracao_extra && (
                        <Badge variant="outline" className="text-[10px]">Fração</Badge>
                      )}
                    </label>
                    <div className="flex items-center gap-1.5">
                      {linha.saldo_pendente_kg !== null && (
                        <span className="text-[11px] text-muted-foreground">
                          Saldo: {linha.saldo_pendente_kg.toFixed(2)} kg
                        </span>
                      )}
                      {linha.prazo_entrega_dias != null && (
                        <Badge variant="outline" className="text-[10px]">
                          Prazo: {linha.prazo_entrega_dias}d
                        </Badge>
                      )}
                      {linha.saldo_atendido && (
                        <Badge variant="secondary" className="text-[10px]">Saldo atendido</Badge>
                      )}
                      {!linha.configurado_para_direcao && (
                        <Badge variant="outline" className="text-[10px]">Padrão Única</Badge>
                      )}
                      {!linha.eh_fracao_extra ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-[11px] rounded-sm"
                          onClick={() => adicionarFracao(linha)}
                        >
                          <Plus className="h-3 w-3 mr-1" />
                          Fração
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-1.5 text-destructive"
                          onClick={() => removerFracao(linha.key)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {linha.selecionado && (
                    <div className="grid gap-2 sm:grid-cols-4 pt-1">
                      <div className="space-y-1">
                        <Label className="text-[11px]">Sujeito</Label>
                        <Select
                          value={linha.subject_type}
                          onValueChange={(v) => updateLinha(linha.key, { subject_type: v as SubjectTypePesagem })}
                        >
                          <SelectTrigger className="h-8 text-xs rounded-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="VEICULO" className="text-xs">Veículo</SelectItem>
                            <SelectItem value="PRODUTO" className="text-xs">Produto</SelectItem>
                            <SelectItem value="VOLUME" className="text-xs">Volume</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">Tipo de pesagem</Label>
                        <Select
                          value={linha.tipo_pesagem}
                          onValueChange={(v) => updateLinha(linha.key, { tipo_pesagem: v as TipoPesagemOrdem })}
                        >
                          <SelectTrigger className="h-8 text-xs rounded-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                              <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {linha.subject_type === "VEICULO" && (
                        <div className="space-y-1">
                          <Label className="text-[11px]">Placa (opcional)</Label>
                          <Input
                            className="h-8 text-xs rounded-sm"
                            placeholder="ABC1D23"
                            value={linha.placa}
                            onChange={(e) => updateLinha(linha.key, { placa: e.target.value })}
                          />
                        </div>
                      )}
                      <div className="space-y-1">
                        <Label className="text-[11px]">Peso previsto (kg)</Label>
                        <Input
                          type="number"
                          className="h-8 text-xs rounded-sm"
                          placeholder="Opcional"
                          value={linha.peso_previsto_kg}
                          onChange={(e) => updateLinha(linha.key, { peso_previsto_kg: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">Data prevista da pesagem</Label>
                        <Input
                          type="datetime-local"
                          className="h-8 text-xs rounded-sm"
                          value={linha.data_agendada}
                          onChange={(e) => updateLinha(linha.key, { data_agendada: e.target.value })}
                        />
                      </div>
                      <div className="sm:col-span-4 flex flex-wrap items-center gap-4 pt-1">
                        <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                          <Checkbox
                            checked={linha.fracionado}
                            onCheckedChange={(v) => updateLinha(linha.key, { fracionado: Boolean(v) })}
                          />
                          Carga fracionada
                        </label>
                        {!linha.configurado_para_direcao && !linha.eh_fracao_extra && (
                          <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                            <Checkbox
                              checked={linha.salvar_como_padrao}
                              onCheckedChange={(v) => updateLinha(linha.key, { salvar_como_padrao: Boolean(v) })}
                            />
                            Salvar como padrão no produto
                          </label>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={totalSelecionadas === 0 || enviarMutation.isPending}
            onClick={() => enviarMutation.mutate()}
          >
            <Scale className="h-3.5 w-3.5 mr-1.5" />
            {enviarMutation.isPending ? "Gerando..." : `Gerar ${totalSelecionadas} Solicitação(ões)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
