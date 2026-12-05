import { Activity } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { TaraWebhooks } from "@/components/balanca/tara-workflows";
export default function Page() { return <div className="flex flex-col gap-6 p-6"><PageHeader title="Webhook da Balança" description="Configure a entrega de eventos do Pondaxis." icon={<Activity className="h-5 w-5" />} breadcrumbs={[{ label: "Operacional" }, { label: "Balança", href: "/dashboard/operacional/balanca" }, { label: "Webhook" }]} /><TaraWebhooks /></div>; }
