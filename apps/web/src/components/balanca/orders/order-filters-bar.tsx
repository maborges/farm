"use client";

import { Calendar, ChevronDown, Filter, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ORDER_NATURE_OPTIONS,
  ORDER_STATUS_OPTIONS,
  ORDER_SUBJECT_OPTIONS,
  areFiltersEqual,
  toggleFilterValue,
  type OrderDateField,
  type OrderFilters,
} from "./order-utils";

function OrderMultiSelectFilter({
  label,
  allLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  allLabel: string;
  options: readonly { value: string; label: string }[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const summary =
    value.length === 0
      ? allLabel
      : value.length === 1
        ? options.find((option) => option.value === value[0])?.label ?? label
        : `${label} (${value.length})`;

  return (
    <div className="space-y-1">
      <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </Label>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={`Filtrar por ${label.toLocaleLowerCase("pt-BR")}`}
            aria-haspopup="dialog"
            className="h-8 w-40 justify-between rounded-sm gap-2 text-xs font-normal"
          >
            <span className="truncate">{summary}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-52 p-2">
          <div
            className="flex flex-col gap-1"
            aria-label={`Opções de ${label.toLocaleLowerCase("pt-BR")}`}
          >
            {options.map((option) => {
              const id = `order-filter-${label.toLowerCase()}-${option.value.toLowerCase()}`;
              return (
                <Label
                  key={option.value}
                  htmlFor={id}
                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-xs font-normal hover:bg-muted"
                >
                  <Checkbox
                    id={id}
                    checked={value.includes(option.value)}
                    onCheckedChange={() => onChange(toggleFilterValue(value, option.value))}
                  />
                  <span>{option.label}</span>
                </Label>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

interface OrderFiltersBarProps {
  draftFilters: OrderFilters;
  appliedFilters: OrderFilters;
  onDraftChange: (updater: (prev: OrderFilters) => OrderFilters) => void;
  onApply: () => void;
  onClear: () => void;
}

export function OrderFiltersBar({
  draftFilters,
  appliedFilters,
  onDraftChange,
  onApply,
  onClear,
}: OrderFiltersBarProps) {
  const hasPendingChanges = !areFiltersEqual(draftFilters, appliedFilters);

  return (
    <div className="rounded-sm border bg-muted/15 p-4 space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label
            htmlFor="order-date-field"
            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            <Calendar className="h-3.5 w-3.5" />
            Filtrar data por
          </Label>
          <Select
            value={draftFilters.dateField}
            onValueChange={(value) =>
              onDraftChange((prev) => ({ ...prev, dateField: value as OrderDateField }))
            }
          >
            <SelectTrigger id="order-date-field" className="h-8 w-40 rounded-sm text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="data_agendada">Previsão</SelectItem>
              <SelectItem value="created_at">Criada em</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label
            htmlFor="order-forecast-from"
            className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            De
          </Label>
          <Input
            id="order-forecast-from"
            type="date"
            value={draftFilters.dateFrom}
            onChange={(e) => onDraftChange((prev) => ({ ...prev, dateFrom: e.target.value }))}
            className="h-8 w-36 rounded-sm text-xs"
          />
        </div>

        <div className="space-y-1">
          <Label
            htmlFor="order-forecast-to"
            className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Até
          </Label>
          <Input
            id="order-forecast-to"
            type="date"
            value={draftFilters.dateTo}
            onChange={(e) => onDraftChange((prev) => ({ ...prev, dateTo: e.target.value }))}
            className="h-8 w-36 rounded-sm text-xs"
          />
        </div>

        <OrderMultiSelectFilter
          label="Status"
          allLabel="Todos os status"
          options={ORDER_STATUS_OPTIONS}
          value={draftFilters.status}
          onChange={(status) => onDraftChange((prev) => ({ ...prev, status }))}
        />
        <OrderMultiSelectFilter
          label="Natureza"
          allLabel="Todas as naturezas"
          options={ORDER_NATURE_OPTIONS}
          value={draftFilters.nature}
          onChange={(nature) => onDraftChange((prev) => ({ ...prev, nature }))}
        />
        <OrderMultiSelectFilter
          label="Objeto"
          allLabel="Todos os objetos"
          options={ORDER_SUBJECT_OPTIONS}
          value={draftFilters.subject}
          onChange={(subject) => onDraftChange((prev) => ({ ...prev, subject }))}
        />

        <div className="ml-auto flex items-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 rounded-sm gap-1.5 text-xs"
            disabled={!hasPendingChanges}
            onClick={onApply}
          >
            <Filter className="h-3.5 w-3.5" /> Filtrar
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 rounded-sm gap-1.5 text-xs"
            onClick={onClear}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Limpar
          </Button>
        </div>
      </div>
    </div>
  );
}
