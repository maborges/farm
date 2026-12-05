import { Activity } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { TaraEvents } from "@/components/balanca/tara-workflows";
export default function Page() { return <div className="flex flex-col gap-6 p-6"><PageHeader title="Eventos da Balança" description="Acompanhe entregas e tentativas dos eventos Pondaxis." icon={<Activity className="h-5 w-5" />} breadcrumbs={[{ label: "Operacional" }, { label: "Balança", href: "/dashboard/operacional/balanca" }, { label: "Eventos" }]} /><TaraEvents /></div>; }
