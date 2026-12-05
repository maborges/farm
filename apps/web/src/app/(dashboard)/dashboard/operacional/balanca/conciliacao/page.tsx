import { GitMerge } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PondaxisReconciliation } from "@/components/balanca/pondaxis-reconciliation";

export default function BalancaConciliacaoPage() {
  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title="Conciliação de Pesagens (Pondaxis)"
        description="Vincule pesagens avulsas a ordens abertas ou gere ordens retroativas."
        icon={<GitMerge className="h-5 w-5" />}
        breadcrumbs={[
          { label: "Operacional" },
          { label: "Balança (Pondaxis)", href: "/dashboard/operacional/balanca" },
          { label: "Conciliação" },
        ]}
      />
      <PondaxisReconciliation />
    </div>
  );
}
