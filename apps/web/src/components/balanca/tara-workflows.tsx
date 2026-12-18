"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCheck,
  Eye,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  ANTIFRAUD_CODE_META,
  getPondaxisErrorMessage,
  type PondaxisEvent,
  type PondaxisInboundEvent,
  type PondaxisWebhook,
  toArray,
  toPaginated,
} from "@/lib/pondaxis";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";

export { TaraOrders } from "./orders/tara-orders";

const formatDateTime = (value?: string | null) => {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("pt-BR");
};

export function TaraEvents() {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [pendingCursor, setPendingCursor] = useState<string | null>(null);
  const [pendingHistory, setPendingHistory] = useState<(string | null)[]>([]);
  const [inspectedPayload, setInspectedPayload] = useState<Record<string, unknown> | null>(null);

  const eventsQuery = useQuery({
    queryKey: ["tara-events"],
    queryFn: async () => toArray<PondaxisEvent>(await apiFetch<unknown>("/integracoes/tara/events", { params: { limit: 50 }, suppressErrorLog: true })),
    retry: false,
  });

  const pendingQuery = useQuery({
    queryKey: ["tara-pending-delivery", pendingCursor],
    queryFn: async () =>
      toPaginated<PondaxisEvent>(
        await apiFetch<unknown>("/integracoes/tara/delivery/pending", {
          params: { limit: 50, ...(pendingCursor ? { cursor: pendingCursor } : {}) },
          suppressErrorLog: true,
        })
      ),
    retry: false,
  });

  const inboundAlertsQuery = useQuery({
    queryKey: ["tara-inbound-alerts"],
    queryFn: async () =>
      toArray<PondaxisInboundEvent>(
        await apiFetch<unknown>("/integracoes/tara/inbound-events", {
          params: { event_type: "balanca.alerta.antifraude.v1", limit: 100 },
          suppressErrorLog: true,
        })
      ),
    retry: false,
  });

  const replay = useMutation({
    mutationFn: (eventId: string) =>
      apiFetch("/integracoes/tara/webhooks/replay", {
        method: "POST",
        body: { event_ids: [eventId] },
      }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-events"] });
      toast({ title: "Evento reenfileirado para entrega no Pondaxis." });
    },
  });

  const ack = useMutation({
    mutationFn: (eventIds: string[]) =>
      apiFetch("/integracoes/tara/delivery/ack", {
        method: "POST",
        body: { event_ids: eventIds },
      }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-pending-delivery"] });
      toast({ title: "Leitura confirmada (Ack) no outbox Pondaxis." });
    },
  });

  const eventsList = toArray<PondaxisEvent>(eventsQuery.data);
  const pendingList = toArray<PondaxisEvent>(pendingQuery.data?.items);
  const inboundAlerts = toArray<PondaxisInboundEvent>(inboundAlertsQuery.data);
  const remoteAlerts = eventsList.filter((e) => e.event_type === "balanca.alerta.antifraude.v1");

  return (
    <div className="space-y-6">
      <Tabs defaultValue="events" className="space-y-4">
        <TabsList className="rounded-sm">
          <TabsTrigger value="events" className="rounded-sm text-xs">
            Eventos & Entregas Webhook ({eventsList.length})
          </TabsTrigger>
          <TabsTrigger value="antifraud" className="rounded-sm text-xs gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5" />
            Alertas Antifraude & Sobrecarga ({inboundAlerts.length + remoteAlerts.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="events" className="space-y-4">
          <Card className="rounded-sm">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Fila Outbox Pendente (Pull / Ack)</CardTitle>
                <CardDescription className="text-xs">
                  Eventos aguardando confirmação de leitura garantida pelo DeepFarms.
                </CardDescription>
              </div>
              {pendingList.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-sm gap-1.5 text-xs"
                  disabled={ack.isPending}
                  onClick={() => ack.mutate(pendingList.map((e) => e.id || e.event_id || "").filter(Boolean))}
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Confirmar Todos (Ack)
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingQuery.isLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : pendingQuery.isError ? (
                <Alert variant="warning" className="rounded-sm">
                  <AlertTitle>Outbox Pull/Ack indisponível para esta credencial</AlertTitle>
                  <AlertDescription className="text-xs">
                    {getPondaxisErrorMessage(pendingQuery.error)} Verifique se a API Key no Portal Pondaxis possui permissão de leitura de entregas/eventos.
                  </AlertDescription>
                </Alert>
              ) : pendingList.length === 0 ? (
                <p className="rounded-sm border border-dashed p-4 text-center text-xs text-muted-foreground">
                  Nenhum evento pendente na fila de entrega.
                </p>
              ) : (
                pendingList.map((row) => {
                  const eid = row.id || row.event_id || "";
                  return (
                    <div key={eid} className="flex flex-wrap items-center justify-between gap-3 rounded-sm border p-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-xs">{row.event_type}</p>
                        <p className="text-xs text-muted-foreground">{formatDateTime(row.created_at)} · {eid}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 rounded-sm"
                          title="Inspecionar payload"
                          onClick={() => setInspectedPayload((row.payload as Record<string, unknown>) ?? (row as unknown as Record<string, unknown>))}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-sm gap-1 text-xs"
                          disabled={ack.isPending || !eid}
                          onClick={() => ack.mutate([eid])}
                        >
                          <CheckCheck className="h-3.5 w-3.5" /> Ack
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-sm text-xs"
                  disabled={pendingHistory.length === 0}
                  onClick={() => {
                    setPendingCursor(pendingHistory.at(-1) ?? null);
                    setPendingHistory(pendingHistory.slice(0, -1));
                  }}
                >
                  Anterior
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-sm text-xs"
                  disabled={!pendingQuery.data?.next_cursor}
                  onClick={() => {
                    setPendingHistory([...pendingHistory, pendingCursor]);
                    setPendingCursor(pendingQuery.data?.next_cursor ?? null);
                  }}
                >
                  Próxima
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-sm">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Histórico de Eventos (`/v1/events`)</CardTitle>
                <CardDescription className="text-xs">
                  Confira entregas de Webhook, tentativas e solicite reenvio (Replay).
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" className="rounded-sm gap-1.5 text-xs" onClick={() => eventsQuery.refetch()}>
                <RefreshCw className="h-3.5 w-3.5" /> Atualizar
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {eventsQuery.isLoading ? (
                <Skeleton className="h-28 w-full" />
              ) : eventsQuery.isError ? (
                <Alert variant="destructive" className="rounded-sm">
                  <AlertTitle>Falha na consulta de eventos</AlertTitle>
                  <AlertDescription className="text-xs">{getPondaxisErrorMessage(eventsQuery.error)}</AlertDescription>
                </Alert>
              ) : eventsList.length === 0 ? (
                <p className="rounded-sm border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Nenhum evento encontrado.
                </p>
              ) : (
                eventsList.map((row) => (
                  <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-sm border p-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-xs">{row.event_type}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(row.created_at)} · {row.attempts ?? 0} tentativa(s) · {row.id}
                      </p>
                      {row.last_error && <p className="mt-1 text-xs text-destructive">{row.last_error}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {row.status && (
                        <Badge variant="secondary" className="rounded-sm text-xs">
                          {row.status}
                        </Badge>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 rounded-sm"
                        title="Inspecionar payload"
                        onClick={() => setInspectedPayload((row.payload as Record<string, unknown>) ?? (row as unknown as Record<string, unknown>))}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                      {row.status !== "ENTREGUE" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-sm gap-1 text-xs"
                          disabled={replay.isPending}
                          onClick={() => replay.mutate(row.id)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Reenviar Webhook
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
              {replay.isError && (
                <Alert variant="destructive" className="rounded-sm">
                  <AlertTitle>Falha no reenvio</AlertTitle>
                  <AlertDescription className="text-xs">{getPondaxisErrorMessage(replay.error)}</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="antifraud" className="space-y-4">
          <Card className="rounded-sm">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-500" /> Alertas Antifraude & Lei da Balança (CONTRAN)
              </CardTitle>
              <CardDescription className="text-xs">
                Ocorrências críticas de pesagem manual, instabilidade, não retorno a zero, desvio de tara e excesso por eixo/PBT.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {inboundAlertsQuery.isLoading && eventsQuery.isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : inboundAlerts.length === 0 && remoteAlerts.length === 0 ? (
                <p className="rounded-sm border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Nenhum alerta antifraude ou de sobrecarga registrado.
                </p>
              ) : (
                <>
                  {inboundAlerts.map((alert) => {
                    const innerPayload = (alert.payload?.payload as Record<string, unknown> | undefined) ?? alert.payload;
                    const code = String(innerPayload?.codigo ?? innerPayload?.alert_code ?? "ALERTA");
                    const meta = ANTIFRAUD_CODE_META[code];
                    return (
                      <div key={alert.event_id} className="flex flex-wrap items-start justify-between gap-3 rounded-sm border p-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Badge variant={meta?.severity === "critical" ? "destructive" : "secondary"} className="rounded-sm text-xs">
                              {meta?.label ?? code}
                            </Badge>
                            <span className="text-xs text-muted-foreground">{formatDateTime(alert.received_at)}</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {meta?.description ?? String(innerPayload?.mensagem ?? innerPayload?.descricao ?? "Alerta recebido via Webhook Pondaxis.")}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 rounded-sm"
                          title="Ver detalhes"
                          onClick={() => setInspectedPayload(alert.payload)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                  {remoteAlerts.map((alert) => {
                    const code = String(alert.payload?.codigo ?? alert.payload?.alert_code ?? "ALERTA");
                    const meta = ANTIFRAUD_CODE_META[code];
                    return (
                      <div key={alert.id} className="flex flex-wrap items-start justify-between gap-3 rounded-sm border p-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Badge variant={meta?.severity === "critical" ? "destructive" : "secondary"} className="rounded-sm text-xs">
                              {meta?.label ?? code}
                            </Badge>
                            <span className="text-xs text-muted-foreground">{formatDateTime(alert.created_at)}</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {meta?.description ?? "Alerta registrado na API Pondaxis."}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 rounded-sm"
                          title="Ver detalhes"
                          onClick={() => setInspectedPayload((alert.payload as Record<string, unknown>) ?? (alert as unknown as Record<string, unknown>))}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(inspectedPayload)} onOpenChange={(open) => !open && setInspectedPayload(null)}>
        <DialogContent className="max-w-xl rounded-sm">
          <DialogHeader>
            <DialogTitle className="text-base">Payload do Evento</DialogTitle>
            <DialogDescription className="text-xs">Conteúdo bruto recebido da Plataforma Pondaxis.</DialogDescription>
          </DialogHeader>
          <pre className="max-h-96 overflow-auto rounded-sm bg-muted p-3 text-xs font-mono">
            {JSON.stringify(inspectedPayload, null, 2)}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const AVAILABLE_EVENT_TYPES = [
  { id: "balanca.pesagem.concluida.v1", label: "Pesagem concluída (balanca.pesagem.concluida.v1)" },
  { id: "balanca.pesagem.etapa_registrada.v1", label: "Etapa intermediária registrada (balanca.pesagem.etapa_registrada.v1)" },
  { id: "balanca.ordem.cancelada.v1", label: "Ordem cancelada / abortada (balanca.ordem.cancelada.v1)" },
  { id: "balanca.alerta.antifraude.v1", label: "Alerta antifraude / CONTRAN (balanca.alerta.antifraude.v1)" },
];

export function TaraWebhooks() {
  const { toast } = useToast();
  const cache = useQueryClient();
  const webhook = useQuery({
    queryKey: ["tara-webhook"],
    queryFn: () => apiFetch<PondaxisWebhook>("/integracoes/tara/webhooks", { suppressErrorLog: true }),
    retry: false,
  });
  const localCreds = useQuery({
    queryKey: ["balanca-webhook-credentials"],
    queryFn: () =>
      apiFetch<Array<{ account_id: string; status: string; rotated_at: string | null }>>(
        "/integracoes/balanca/webhook-credentials",
        { suppressErrorLog: true }
      ),
    retry: false,
  });
  const [target, setTarget] = useState("");
  const [accountId, setAccountId] = useState("");
  const [secret, setSecret] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [eventTypes, setEventTypes] = useState<string[]>([
    "balanca.pesagem.concluida.v1",
    "balanca.alerta.antifraude.v1",
  ]);

  const knownAccountId =
    accountId.trim() ||
    webhook.data?.account_id ||
    localCreds.data?.[0]?.account_id ||
    "";

  const save = useMutation({
    mutationFn: async () => {
      const savedWebhook = await apiFetch<PondaxisWebhook>("/integracoes/tara/webhooks", {
        method: "PUT",
        body: {
          target_url: (target || webhook.data?.target_url || "").trim(),
          ...(secret ? { hmac_secret: secret } : {}),
          is_active: isActive,
          event_types: eventTypes,
          max_attempts: webhook.data?.max_attempts ?? 8,
          retry_base_seconds: webhook.data?.retry_base_seconds ?? 2,
        },
      });
      const resolvedAccountId = (
        accountId.trim() ||
        savedWebhook?.account_id ||
        webhook.data?.account_id ||
        localCreds.data?.[0]?.account_id ||
        ""
      ).trim();
      let localSynced = false;
      if (secret && resolvedAccountId) {
        await apiFetch("/integracoes/balanca/webhook-credentials", {
          method: "PUT",
          body: { account_id: resolvedAccountId, secret },
        });
        localSynced = true;
      }
      return { savedWebhook, localSynced, hadSecret: Boolean(secret) };
    },
    onSuccess: ({ localSynced, hadSecret }) => {
      setSecret("");
      cache.invalidateQueries({ queryKey: ["tara-webhook"] });
      cache.invalidateQueries({ queryKey: ["balanca-webhook-credentials"] });
      if (hadSecret && !localSynced) {
        toast({
          title: "Webhook salvo no Pondaxis, mas falta o UUID da Conta.",
          description: "Informe o UUID da Conta Pondaxis para gravar o segredo HMAC localmente no DeepFarms.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: localSynced
          ? "Webhook salvo no Pondaxis e segredo HMAC sincronizado."
          : "Webhook salvo no Pondaxis.",
      });
    },
    onError: (err) => {
      toast({
        title: "Falha ao salvar webhook",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  function toggleEventType(id: string) {
    setEventTypes((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  return (
    <Card className="rounded-sm">
      <CardHeader>
        <CardTitle className="text-base">Destino do Webhook (Pondaxis)</CardTitle>
        <CardDescription className="text-xs">
          O segredo HMAC (mínimo 32 caracteres) é enviado somente ao salvar e validado via SHA-256 no receptor `/api/webhooks/pondaxis`.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {webhook.isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : webhook.data ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge className="rounded-sm">{webhook.data.status || (webhook.data.is_active ? "ATIVO" : "INATIVO")}</Badge>
            <span className="break-all text-muted-foreground font-mono">{webhook.data.target_url}</span>
          </div>
        ) : (
          webhook.isError && (
            <p className="text-xs text-muted-foreground">Webhook ainda não configurado ou Pondaxis indisponível.</p>
          )
        )}

        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="webhook-target" className="text-xs">URL de destino HTTPS</Label>
            <Input
              id="webhook-target"
              type="url"
              required={!webhook.data}
              placeholder={webhook.data?.target_url || "https://seu-dominio/api/webhooks/pondaxis"}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="h-8 text-xs rounded-sm font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              O Pondaxis exige protocolo <code>https://</code>. Em desenvolvimento local, use um túnel HTTPS (ex.: <code>cloudflared</code>/<code>ngrok</code>) apontando para <code>http://localhost:3004/api/webhooks/pondaxis</code>.
            </p>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="webhook-account-id" className="text-xs">
              UUID da Conta Pondaxis {localCreds.data?.[0]?.account_id ? "(sincronizado localmente)" : "(para validar HMAC recebido)"}
            </Label>
            <Input
              id="webhook-account-id"
              type="text"
              placeholder={knownAccountId || "00000000-0000-0000-0000-000000000000"}
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="h-8 text-xs rounded-sm font-mono"
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="webhook-secret" className="text-xs">
              Segredo HMAC {webhook.data ? "(preencha apenas para trocar)" : "(obrigatório, mín. 32 caracteres)"}
            </Label>
            <Input
              id="webhook-secret"
              type="password"
              minLength={32}
              required={!webhook.data}
              autoComplete="new-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              className="h-8 text-xs rounded-sm font-mono"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label className="text-xs">Eventos assinados</Label>
            <div className="grid gap-2">
              {AVAILABLE_EVENT_TYPES.map((ev) => (
                <label key={ev.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <Checkbox
                    checked={eventTypes.includes(ev.id)}
                    onCheckedChange={() => toggleEventType(ev.id)}
                  />
                  <span>{ev.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 md:col-span-2">
            <Switch checked={isActive} onCheckedChange={setIsActive} id="webhook-active" />
            <Label htmlFor="webhook-active" className="text-xs">Webhook ativo</Label>
          </div>
          {save.isError && (
            <Alert variant="destructive" className="md:col-span-2 rounded-sm">
              <AlertTitle>Falha ao salvar webhook</AlertTitle>
              <AlertDescription className="text-xs">{getPondaxisErrorMessage(save.error)}</AlertDescription>
            </Alert>
          )}
          <div className="md:col-span-2">
            <Button type="submit" size="sm" variant="outline" className="rounded-sm text-xs" disabled={save.isPending || eventTypes.length === 0}>
              {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
              Salvar webhook
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
