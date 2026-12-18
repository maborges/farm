"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { HelpCircle, Loader2, Plus } from "lucide-react";
import { z } from "zod";
import { apiFetch } from "@/lib/api";
import {
  filterCompatibleStations,
  getPondaxisErrorMessage,
  type PondaxisConfig,
  type PondaxisOrder,
  type PondaxisStation,
} from "@/lib/pondaxis";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";

const createOrderSchema = z.object({
  descricao: z.string().max(160, "Máximo de 160 caracteres").optional().default(""),
  tipo_balanca: z.enum(["RODOVIARIA", "CURRAL", "ESTOQUE"]),
  estacao_id: z.string().optional().default(""),
  peso_previsto_kg: z
    .string()
    .optional()
    .default("")
    .refine((val) => !val || (!Number.isNaN(Number(val)) && Number(val) >= 0), {
      message: "Peso previsto deve ser maior ou igual a zero",
    }),
  fracionado: z.boolean().default(false),
  external_reference: z.string().max(180, "Máximo de 180 caracteres").optional().default(""),
  correlation_id: z.string().max(120, "Máximo de 120 caracteres").optional().default(""),
  subject_type: z.enum(["VEICULO", "ANIMAL", "PRODUTO", "VOLUME"]),
  tipo_pesagem: z.enum([
    "UNICA",
    "DUPLA",
    "DUPLA_ENTRADA_DESCARGA",
    "DUPLA_SAIDA_CARREGAMENTO",
    "MULTIPLA",
  ]),
  natureza_operacao: z.enum(["RECEBIMENTO", "EXPEDICAO", "TRANSFERENCIA", "DEVOLUCAO", "OUTRA"]),
  data_agendada: z.string().optional().default(""),
  numero_documento_fiscal: z.string().optional().default(""),
  placa: z.string().optional().default(""),
  motorista_documento: z.string().optional().default(""),
  produto_codigo: z.string().optional().default(""),
  lote_codigo: z.string().optional().default(""),
  categoria_animal_codigo: z.string().optional().default(""),
  observacoes: z.string().optional().default(""),
});

type CreateOrderFormValues = z.infer<typeof createOrderSchema>;

const DEFAULT_VALUES: CreateOrderFormValues = {
  descricao: "",
  tipo_balanca: "RODOVIARIA",
  estacao_id: "",
  peso_previsto_kg: "",
  fracionado: false,
  external_reference: "",
  correlation_id: "",
  subject_type: "VEICULO",
  tipo_pesagem: "DUPLA",
  natureza_operacao: "RECEBIMENTO",
  data_agendada: "",
  numero_documento_fiscal: "",
  placa: "",
  motorista_documento: "",
  produto_codigo: "",
  lote_codigo: "",
  categoria_animal_codigo: "",
  observacoes: "",
};

function FieldHelp({ text }: { text: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex text-muted-foreground hover:text-foreground"
            aria-label={text}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-xs">{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

interface CreateOrderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stations: PondaxisStation[];
  config?: PondaxisConfig;
  onCreated: () => void;
}

export function CreateOrderDialog({
  open,
  onOpenChange,
  stations,
  config,
  onCreated,
}: CreateOrderDialogProps) {
  const { toast } = useToast();
  const cache = useQueryClient();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CreateOrderFormValues>({
    resolver: zodResolver(createOrderSchema),
    defaultValues: DEFAULT_VALUES,
  });

  const tipoBalanca = watch("tipo_balanca");
  const subjectType = watch("subject_type");
  const tipoPesagem = watch("tipo_pesagem");
  const estacaoId = watch("estacao_id");
  const pesoPrevistoKg = watch("peso_previsto_kg");
  const fracionado = watch("fracionado");
  const naturezaOperacao = watch("natureza_operacao");

  const compatibleStations = filterCompatibleStations(
    stations,
    tipoBalanca,
    Number(pesoPrevistoKg) || null,
    fracionado
  );

  const createMutation = useMutation({
    mutationFn: (values: CreateOrderFormValues) => {
      const generatedRef = `manual:${Date.now()}`;
      const externalReference = values.external_reference.trim() || generatedRef;
      const correlationId = values.correlation_id.trim() || externalReference;

      return apiFetch<PondaxisOrder>("/integracoes/tara/orders", {
        method: "POST",
        body: {
          client_system: config?.client_system || "DeepFarms",
          client_tenant_id: config?.client_tenant_id || config?.tenant_id || "default",
          external_reference: externalReference,
          correlation_id: correlationId,
          subject_type: values.subject_type,
          ...(values.estacao_id ? { estacao_id: values.estacao_id } : {}),
          tipo_pesagem: values.tipo_pesagem,
          natureza_operacao: values.natureza_operacao,
          modalidade: values.tipo_pesagem === "MULTIPLA" ? "MULTIPLA" : "UNICA",
          ...(values.data_agendada ? { data_agendada: values.data_agendada } : {}),
          ...(values.numero_documento_fiscal.trim()
            ? { numero_documento_fiscal: values.numero_documento_fiscal.trim() }
            : {}),
          contexto: {
            tipo_balanca: values.tipo_balanca,
            ...(values.descricao.trim() ? { descricao: values.descricao.trim() } : {}),
            ...(Number(values.peso_previsto_kg) > 0
              ? { peso_previsto_kg: Number(values.peso_previsto_kg) }
              : {}),
            ...(values.fracionado ? { fracionado: true } : {}),
            ...(values.placa.trim() ? { placa: values.placa.trim().toUpperCase() } : {}),
            ...(values.motorista_documento.trim()
              ? { motorista_documento: values.motorista_documento.replace(/\D/g, "") }
              : {}),
            ...(values.produto_codigo.trim()
              ? { produto_codigo: values.produto_codigo.trim() }
              : {}),
            ...(values.lote_codigo.trim() ? { lote_codigo: values.lote_codigo.trim() } : {}),
            ...(values.categoria_animal_codigo.trim()
              ? { categoria_animal_codigo: values.categoria_animal_codigo.trim() }
              : {}),
            ...(values.observacoes.trim() ? { observacoes: values.observacoes.trim() } : {}),
          },
        },
      });
    },
    onSuccess: () => {
      reset(DEFAULT_VALUES);
      onOpenChange(false);
      onCreated();
      cache.invalidateQueries({ queryKey: ["tara-orders"] });
      toast({ title: "Ordem criada no Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Incompatibilidade ou erro ao criar ordem",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const handleScaleChange = (nextScale: "RODOVIARIA" | "CURRAL" | "ESTOQUE") => {
    setValue("tipo_balanca", nextScale);
    setValue("estacao_id", "");
    if (nextScale === "RODOVIARIA") {
      setValue("subject_type", "VEICULO");
      setValue("tipo_pesagem", "DUPLA");
    } else if (nextScale === "CURRAL") {
      setValue("subject_type", "ANIMAL");
      setValue("tipo_pesagem", "UNICA");
    } else {
      setValue("subject_type", "PRODUTO");
      setValue("tipo_pesagem", "UNICA");
    }
  };

  const showVehicleFields = tipoBalanca === "RODOVIARIA" || subjectType === "VEICULO";
  const showAnimalFields = tipoBalanca === "CURRAL" || subjectType === "ANIMAL";
  const showProductFields =
    tipoBalanca === "ESTOQUE" ||
    tipoBalanca === "RODOVIARIA" ||
    subjectType === "PRODUTO" ||
    subjectType === "VOLUME";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl gap-0 rounded-sm p-0">
        <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
          <DialogTitle>Nova Ordem de Pesagem</DialogTitle>
          <DialogDescription>
            Envie uma ordem programada para a fila das estações Pondaxis.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={handleSubmit((values) => createMutation.mutate(values))}
        >
          <DialogBody className="grid gap-4 px-4 py-4 sm:px-6 md:grid-cols-2">
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label
                htmlFor="order-description"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Descrição
              </Label>
              <Input
                id="order-description"
                maxLength={160}
                placeholder="Ex.: Pedido #PC-0042 — Soja / Lote Engorda 01 / Adubo NPK"
                className="h-8 text-xs rounded-sm"
                {...register("descricao")}
              />
              {errors.descricao && (
                <span className="text-[11px] text-destructive">{errors.descricao.message}</span>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-scale-type"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Tipo de balança
              </Label>
              <Select
                value={tipoBalanca}
                onValueChange={(v) => handleScaleChange(v as "RODOVIARIA" | "CURRAL" | "ESTOQUE")}
              >
                <SelectTrigger id="order-scale-type" className="h-8 text-xs rounded-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RODOVIARIA">Balança Rodoviária</SelectItem>
                  <SelectItem value="CURRAL">Balança de Curral</SelectItem>
                  <SelectItem value="ESTOQUE">Balança de Estoque</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-subject"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Objeto
              </Label>
              <Select
                value={subjectType}
                onValueChange={(v) =>
                  setValue("subject_type", v as CreateOrderFormValues["subject_type"])
                }
              >
                <SelectTrigger id="order-subject" className="h-8 text-xs rounded-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="VEICULO">Veículo (Carga / Grãos / Insumos)</SelectItem>
                  <SelectItem value="ANIMAL">Animal (Individual / Lote Pecuário)</SelectItem>
                  <SelectItem value="PRODUTO">Produto (Sacaria / Estoque)</SelectItem>
                  <SelectItem value="VOLUME">Volume (Pallet / Big Bag)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-station"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Estação compatível (opcional)
              </Label>
              <Select
                value={estacaoId || "__AUTO__"}
                onValueChange={(v) => setValue("estacao_id", v === "__AUTO__" ? "" : v)}
              >
                <SelectTrigger id="order-station" className="h-8 text-xs rounded-sm">
                  <SelectValue placeholder="Qualquer estação compatível" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__AUTO__">Qualquer estação compatível</SelectItem>
                  {compatibleStations.map((st) => (
                    <SelectItem key={st.id} value={st.id}>
                      {st.nome || st.codigo || "Estação"}
                      {st.capacidade_maxima_kg != null
                        ? ` (${Number(st.capacidade_maxima_kg).toLocaleString("pt-BR")} kg)`
                        : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-expected-weight"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Peso previsto (kg)
              </Label>
              <Input
                id="order-expected-weight"
                type="number"
                min="0"
                step="0.01"
                placeholder="Ex.: 32000"
                className="h-8 text-xs rounded-sm"
                {...register("peso_previsto_kg")}
              />
              {errors.peso_previsto_kg && (
                <span className="text-[11px] text-destructive">
                  {errors.peso_previsto_kg.message}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 md:col-span-2">
              <Checkbox
                id="order-fractioned"
                checked={fracionado}
                onCheckedChange={(checked) => setValue("fracionado", Boolean(checked))}
              />
              <Label htmlFor="order-fractioned" className="text-xs cursor-pointer">
                Pesagem fracionada (múltiplas viagens, pallets ou lotes abaixo da capacidade da
                balança)
              </Label>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-type"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Tipo de pesagem
              </Label>
              <Select
                value={tipoPesagem}
                onValueChange={(v) =>
                  setValue("tipo_pesagem", v as CreateOrderFormValues["tipo_pesagem"])
                }
              >
                <SelectTrigger id="order-type" className="h-8 text-xs rounded-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="UNICA">Única</SelectItem>
                  <SelectItem value="DUPLA">Dupla (Entrada + Saída)</SelectItem>
                  <SelectItem value="DUPLA_ENTRADA_DESCARGA">Dupla — Entrada e Descarga</SelectItem>
                  <SelectItem value="DUPLA_SAIDA_CARREGAMENTO">
                    Dupla — Saída e Carregamento
                  </SelectItem>
                  <SelectItem value="MULTIPLA">Múltipla (com Marcos Oficiais)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-nature"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Natureza da operação
              </Label>
              <Select
                value={naturezaOperacao}
                onValueChange={(v) =>
                  setValue("natureza_operacao", v as CreateOrderFormValues["natureza_operacao"])
                }
              >
                <SelectTrigger id="order-nature" className="h-8 text-xs rounded-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RECEBIMENTO">Recebimento</SelectItem>
                  <SelectItem value="EXPEDICAO">Expedição</SelectItem>
                  <SelectItem value="TRANSFERENCIA">Transferência</SelectItem>
                  <SelectItem value="DEVOLUCAO">Devolução</SelectItem>
                  <SelectItem value="OUTRA">Outra</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-date"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Data agendada
              </Label>
              <Input
                id="order-date"
                type="date"
                className="h-8 text-xs rounded-sm"
                {...register("data_agendada")}
              />
            </div>

            {showVehicleFields && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label
                    htmlFor="order-placa"
                    className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Placa do Veículo
                  </Label>
                  <Input
                    id="order-placa"
                    placeholder="ABC1D23"
                    className="h-8 text-xs rounded-sm font-mono uppercase"
                    {...register("placa")}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label
                    htmlFor="order-motorista"
                    className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    CPF do Motorista
                  </Label>
                  <Input
                    id="order-motorista"
                    placeholder="12345678901"
                    className="h-8 text-xs rounded-sm"
                    {...register("motorista_documento")}
                  />
                </div>
              </>
            )}

            {showProductFields && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label
                    htmlFor="order-nf"
                    className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Documento Fiscal (NF-e)
                  </Label>
                  <Input
                    id="order-nf"
                    placeholder="000123456"
                    className="h-8 text-xs rounded-sm"
                    {...register("numero_documento_fiscal")}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label
                    htmlFor="order-produto"
                    className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Código do Produto
                  </Label>
                  <Input
                    id="order-produto"
                    placeholder="SOJA-COM"
                    className="h-8 text-xs rounded-sm"
                    {...register("produto_codigo")}
                  />
                </div>
              </>
            )}

            {showAnimalFields && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label
                    htmlFor="order-lote"
                    className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Lote / Piquete (Pecuária)
                  </Label>
                  <Input
                    id="order-lote"
                    placeholder="PIQ-04"
                    className="h-8 text-xs rounded-sm"
                    {...register("lote_codigo")}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label
                    htmlFor="order-cat"
                    className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Categoria Animal
                  </Label>
                  <Input
                    id="order-cat"
                    placeholder="BOI-MAGRO"
                    className="h-8 text-xs rounded-sm"
                    {...register("categoria_animal_codigo")}
                  />
                </div>
              </>
            )}

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-reference"
                className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Referência externa (opcional)
                <FieldHelp text="Identificador único no DeepFarms. Se deixado em branco, será gerado automaticamente." />
              </Label>
              <Input
                id="order-reference"
                maxLength={180}
                placeholder="Gerado automaticamente se vazio"
                className="h-8 text-xs rounded-sm"
                {...register("external_reference")}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="order-correlation"
                className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                ID de correlação (opcional)
                <FieldHelp text="Chave para agrupar safra, contrato ou manejo (ex: safra-2526-contrato-88)." />
              </Label>
              <Input
                id="order-correlation"
                maxLength={120}
                placeholder="safra-2526-contrato-88"
                className="h-8 text-xs rounded-sm"
                {...register("correlation_id")}
              />
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label
                htmlFor="order-obs"
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Observações
              </Label>
              <Input
                id="order-obs"
                placeholder="Talhão 07 - Colheita Safra"
                className="h-8 text-xs rounded-sm"
                {...register("observacoes")}
              />
            </div>

            {createMutation.isError && (
              <Alert variant="destructive" className="md:col-span-2 rounded-sm">
                <AlertTitle>Falha ao criar ordem</AlertTitle>
                <AlertDescription className="text-xs">
                  {getPondaxisErrorMessage(createMutation.error)}
                </AlertDescription>
              </Alert>
            )}
          </DialogBody>
          <DialogFooter className="shrink-0 px-4 sm:px-6">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-sm text-xs"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="rounded-sm gap-1.5 text-xs"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Criar Ordem
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
