"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Sprout } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { getSafraLabel } from "@/lib/safra-label";

interface SafraBasic {
  id: string;
  ano_safra: string;
  cultura: string | null;
}

export function SafraContextBanner() {
  const searchParams = useSearchParams();
  const safraId = searchParams.get("safra_id");

  const { data: safra } = useQuery<SafraBasic>({
    queryKey: ["safra-context-banner", safraId],
    queryFn: () => apiFetch<SafraBasic>(`/safras/${safraId}`),
    enabled: Boolean(safraId),
    staleTime: 60_000,
    retry: false,
  });

  if (!safraId) return null;

  return (
    <div className="rounded-sm border border-primary/30 bg-primary/[0.04] px-4 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2 text-sm">
        <Sprout className="size-4 text-primary shrink-0" />
        <span className="text-muted-foreground">
          Contexto da safra:
        </span>
        <span className="font-medium text-foreground">
          {safra ? getSafraLabel(safra) : "Carregando safra..."}
        </span>
      </div>
      <Button asChild size="sm" variant="outline" className="w-fit rounded-sm">
        <Link href={`/agricola/safras/${safraId}`}>
          <ArrowLeft className="mr-1.5 size-3.5" />
          Voltar para a safra
        </Link>
      </Button>
    </div>
  );
}
