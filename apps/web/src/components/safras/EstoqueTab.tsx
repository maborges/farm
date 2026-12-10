'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useEstoque, MovimentacaoFilters } from '@/hooks/use-estoque';
import { SaldoGrid } from '@/components/estoque/SaldoGrid';
import { MovimentacaoFilters as FiltersComponent } from '@/components/estoque/MovimentacaoFilters';
import { MovimentacaoTimeline } from '@/components/estoque/MovimentacaoTimeline';
import { MovimentacaoTable } from '@/components/estoque/MovimentacaoTable';
import { LotesCard } from '@/components/estoque/LotesCard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AlertCircle, ClipboardList, ExternalLink, Plus } from 'lucide-react';

interface SafraSolicitacaoResumo {
  id: string;
  numero?: string | null;
  produto_nome?: string | null;
  quantidade_solicitada?: number | null;
  unidade?: string | null;
  status: string;
  itens?: { id: string; produto_nome?: string | null; quantidade_solicitada: number; unidade: string }[];
}

const SOLICITACAO_STATUS_LABELS: Record<string, string> = {
  ABERTA: 'Aberta',
  EM_ANALISE: 'Em Análise',
  APROVADA: 'Aprovada',
  EM_COTACAO: 'Em Cotação',
  PEDIDO_EMITIDO: 'Pedido Emitido',
  PARCIALMENTE_ATENDIDA: 'Parcialmente Atendida',
  ATENDIDA: 'Atendida',
  ENCERRADA: 'Encerrada',
  CANCELADA: 'Cancelada',
  RECUSADA: 'Recusada',
};

interface EstoqueTabProps {
  safraId: string;
}

export function EstoqueTab({ safraId }: EstoqueTabProps) {
  const [movimentacaoFilters, setMovimentacaoFilters] = useState<MovimentacaoFilters>({
    limit: 100,
    offset: 0,
  });

  const { saldo, movimentacoes, isLoading, isError, error, refetch } = useEstoque(
    safraId,
    movimentacaoFilters
  );

  const { data: solicitacoesSafra = [] } = useQuery<SafraSolicitacaoResumo[]>({
    queryKey: ['compras-solicitacoes-safra', safraId],
    queryFn: () =>
      apiFetch(`/compras/solicitacoes?origem_tipo=SAFRA&origem_id=${safraId}`),
    enabled: Boolean(safraId),
  });

  // Extract unique deposits for filter dropdown
  const depositosUnicos = useMemo(() => {
    if (!saldo.data?.depositos) return [];
    return saldo.data.depositos.map((d) => ({
      id: d.deposito_id,
      nome: d.deposito_nome,
    }));
  }, [saldo.data?.depositos]);

  const handleFilterChange = (filters: MovimentacaoFilters) => {
    setMovimentacaoFilters({
      ...filters,
      limit: 100,
      offset: 0, // Reset para primeira página
    });
  };

  const handlePageChange = (offset: number) => {
    setMovimentacaoFilters((prev) => ({
      ...prev,
      offset,
    }));
  };

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>
          Erro ao carregar dados de estoque. Verifique sua conexão e tente novamente.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      {/* SEÇÃO 1: Saldo Atual */}
      <div className="space-y-3">
        <div>
          <h3 className="text-lg font-semibold">Saldo Atual</h3>
          <p className="text-sm text-muted-foreground">
            Quantidade disponível por depósito
          </p>
        </div>
        <SaldoGrid
          data={saldo.data}
          isLoading={saldo.isLoading}
          isError={saldo.isError}
        />
      </div>

      {/* SEÇÃO 1.5: Lotes Consumidos (P0 Rastreabilidade) */}
      <div className="space-y-3">
        <LotesCard safraId={safraId} />
      </div>

      {/* SEÇÃO 1.8: Solicitações de Compra da Safra */}
      <div className="space-y-3 rounded-sm border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <ClipboardList className="size-4 text-primary" />
              Solicitações de Compra da Safra
            </h3>
            <p className="text-xs text-muted-foreground">
              Pedidos de reposição e insumos solicitados para o estoque desta safra.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/suprimentos/compras/solicitacoes?origem_tipo=SAFRA&origem_id=${safraId}`}>
                <ExternalLink className="mr-1.5 size-3.5" />
                Ver em Compras
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/suprimentos/compras/solicitacoes?origem_tipo=SAFRA&origem_id=${safraId}&novo=1`}>
                <Plus className="mr-1.5 size-3.5" />
                Nova Solicitação
              </Link>
            </Button>
          </div>
        </div>
        {solicitacoesSafra.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhuma solicitação de compra vinculada diretamente a esta safra até o momento.
          </p>
        ) : (
          <div className="divide-y rounded-sm border">
            {solicitacoesSafra.slice(0, 5).map((sol) => {
              const primeiroItem = sol.itens?.[0];
              const titulo =
                sol.itens && sol.itens.length > 1
                  ? `${primeiroItem?.produto_nome || sol.produto_nome || 'Item'} (+${sol.itens.length - 1})`
                  : primeiroItem?.produto_nome || sol.produto_nome || 'Solicitação';
              return (
                <div key={sol.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono text-[10px] font-bold text-muted-foreground mr-2">
                      {sol.numero || sol.id.slice(0, 8)}
                    </span>
                    <span className="font-medium truncate">{titulo}</span>
                  </div>
                  <Badge variant="outline" className="rounded-sm text-[10px] font-bold uppercase shrink-0">
                    {SOLICITACAO_STATUS_LABELS[sol.status] || sol.status}
                  </Badge>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SEÇÃO 2: Histórico com Filtros e Timeline */}
      <div className="space-y-3">
        <div>
          <h3 className="text-lg font-semibold">Histórico</h3>
          <p className="text-sm text-muted-foreground">
            Movimentações e timeline de consumo
          </p>
        </div>

        {/* Filtros */}
        <FiltersComponent
          onFilterChange={handleFilterChange}
          depositos={depositosUnicos}
          isLoading={movimentacoes.isLoading}
        />

        {/* Timeline */}
        <MovimentacaoTimeline
          movimentacoes={movimentacoes.data?.movimentacoes}
          isLoading={movimentacoes.isLoading}
        />

        {/* Tabela */}
        <MovimentacaoTable
          data={movimentacoes.data}
          isLoading={movimentacoes.isLoading}
          onPageChange={handlePageChange}
          currentOffset={movimentacaoFilters.offset || 0}
        />
      </div>
    </div>
  );
}
