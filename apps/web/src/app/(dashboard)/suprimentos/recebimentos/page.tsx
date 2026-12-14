import type { ComponentProps } from "react";
import { apiFetchServer } from "@/lib/api-server";
import { RecebimentosClient } from "./RecebimentosClient";

export const dynamic = "force-dynamic";

type RecebimentosClientProps = ComponentProps<typeof RecebimentosClient>;

export const metadata = {
  title: "Recebimento (Expedição) | AGRO",
  description: "Fila de conferência física, pesagem e recusa de entregas de pedidos de compra.",
};

export default async function RecebimentosExpedicaoPage() {
  let initialPedidos: RecebimentosClientProps["initialPedidos"] = [];
  try {
    initialPedidos = await apiFetchServer<RecebimentosClientProps["initialPedidos"]>("/compras/expedicao/fila");
  } catch (error) {
    console.error("Erro ao carregar fila de recebimento da expedição:", error);
  }

  return <RecebimentosClient initialPedidos={initialPedidos} />;
}
