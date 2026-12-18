import { ClipboardList } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { TaraOrders } from "@/components/balanca/orders/tara-orders";

export default function Page() {
  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title="Ordens da Balança"
        description="Crie e acompanhe ordens de pesagem no Pondaxis."
        icon={<ClipboardList className="h-5 w-5" />}
        breadcrumbs={[
          { label: "Operacional" },
          { label: "Balança", href: "/dashboard/operacional/balanca" },
          { label: "Ordens" },
        ]}
      />
      <TaraOrders />
    </div>
  );
}
