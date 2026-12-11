'use client';

import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

export interface LoteItem {
  id: string;
  numero_lote: string;
  produto_id: string;
  produto_nome: string;
  deposito_id: string;
  deposito_nome: string;
  quantidade_inicial: number;
  quantidade_atual: number;
  custo_unitario: number;
  status: 'ATIVO' | 'ESGOTADO';
  data_fabricacao: string | null;
  data_validade: string | null;
  nota_fiscal_ref: string | null;
  created_at: string;
}

export interface EstoqueLotesResponse {
  safra_id: string;
  total_lotes: number;
  lotes: LoteItem[];
}

export function useEstoqueLotes(safraId: string, depositoId?: string) {
  return useQuery({
    queryKey: ['estoque-lotes-safra-v2', safraId, depositoId],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (depositoId) params.append('deposito_id', depositoId);

      const queryString = params.toString();
      const url = queryString
        ? `/safras/${safraId}/estoque/lotes?${queryString}`
        : `/safras/${safraId}/estoque/lotes`;
      return apiFetch<EstoqueLotesResponse>(url);
    },
    enabled: !!safraId,
    retry: false,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}
