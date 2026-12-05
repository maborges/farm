import { Database } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PondaxisCatalogs } from "@/components/balanca/pondaxis-catalogs";

export default function BalancaCadastrosPage() {
  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title="Cadastros da Balança (Pondaxis)"
        description="Sincronize produtos, sacarias, participantes, motoristas, veículos, lotes e categorias animais."
        icon={<Database className="h-5 w-5" />}
        breadcrumbs={[
          { label: "Operacional" },
          { label: "Balança (Pondaxis)", href: "/dashboard/operacional/balanca" },
          { label: "Cadastros" },
        ]}
      />
      <PondaxisCatalogs />
    </div>
  );
}
