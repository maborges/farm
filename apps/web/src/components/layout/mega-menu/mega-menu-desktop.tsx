import React, { useState } from "react";
import Link from "next/link";
import { Layers, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import type {
    BackofficeSection,
    SidebarMenuItem,
    SidebarModuleGroup,
    SidebarSection,
} from "@/lib/sidebar-config";
import { isItemActive } from "@/lib/sidebar-navigation";
import { cn } from "@/lib/utils";
import { buildMegaMenuCategories, escapeRegex, type MegaMenuCategory } from "./mega-menu-groups";

function Highlight({ text, highlight }: { text: string; highlight: string }) {
    if (!highlight.trim()) return <>{text}</>;
    const escaped = escapeRegex(highlight.trim());
    const regex = new RegExp(`(${escaped})`, "gi");
    const splitRegex = new RegExp(`(${escaped})`, "i");
    const parts = text.split(regex);
    return (
        <>
            {parts.map((part, i) =>
                splitRegex.test(part) ? (
                    <span key={i} className="bg-primary/20 text-primary font-medium rounded-sm px-0.5">
                        {part}
                    </span>
                ) : (
                    <span key={i}>{part}</span>
                )
            )}
        </>
    );
}

interface MegaMenuDesktopProps {
    moduleGroups: SidebarModuleGroup[];
    coreSections?: SidebarSection[];
    backofficeSections?: BackofficeSection[];
    accessItems?: SidebarMenuItem[];
    settingsItems?: SidebarMenuItem[];
    pathname: string;
    searchParams: URLSearchParams;
    onClose: () => void;
}

export function MegaMenuDesktop({
    moduleGroups,
    coreSections = [],
    backofficeSections = [],
    accessItems = [],
    settingsItems = [],
    pathname,
    searchParams,
    onClose,
}: MegaMenuDesktopProps) {
    const [search, setSearch] = useState("");
    const [selectedCategoryKey, setSelectedCategoryKey] = useState<string>("ALL");

    const categories = buildMegaMenuCategories({
        moduleGroups,
        coreSections,
        backofficeSections,
        accessItems,
        settingsItems,
        search,
    });

    const isSearching = search.trim().length > 0;
    const effectiveCategoryKey = isSearching
        ? "ALL"
        : categories.some((c) => c.key === selectedCategoryKey)
            ? selectedCategoryKey
            : "ALL";

    const visibleCategories: MegaMenuCategory[] =
        effectiveCategoryKey === "ALL"
            ? categories
            : categories.filter((c) => c.key === effectiveCategoryKey);

    const flatGroups = visibleCategories.flatMap((category) =>
        category.groups.map((group) => ({
            ...group,
            categoryLabel: category.label,
        }))
    );

    const isSingleGroupView =
        !isSearching &&
        effectiveCategoryKey !== "ALL" &&
        flatGroups.length === 1 &&
        flatGroups[0].sections.length > 1;

    const totalItemsCount = flatGroups.reduce(
        (acc, g) => acc + g.sections.reduce((sAcc, s) => sAcc + s.items.length, 0),
        0
    );

    return (
        <div
            className="glass-surface flex flex-col max-h-[80vh] rounded-sm overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Mega Menu"
        >
            {/* Topo: Busca compacta */}
            <div className="flex items-center gap-3 border-b border-border/60 bg-muted/20 px-4 py-3">
                <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                        placeholder="Buscar módulo, seção ou página..."
                        className="pl-8 text-xs bg-background/70"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        autoFocus
                    />
                </div>
                <span className="hidden sm:inline-block text-xs tabular-nums text-muted-foreground shrink-0">
                    {totalItemsCount} {totalItemsCount === 1 ? "destino" : "destinos"}
                </span>
            </div>

            {/* Corpo: Rail de categorias à esquerda + Conteúdo compacto à direita */}
            <div className="flex min-h-0 flex-1">
                {!isSearching && categories.length > 1 && (
                    <aside
                        aria-label="Categorias do menu"
                        className="w-48 shrink-0 border-r border-border/60 bg-muted/15 p-2 space-y-1 overflow-y-auto"
                    >
                        <button
                            type="button"
                            onClick={() => setSelectedCategoryKey("ALL")}
                            className={cn(
                                "flex w-full items-center justify-between rounded-sm px-2.5 py-2 text-left text-xs font-medium transition-colors",
                                effectiveCategoryKey === "ALL"
                                    ? "bg-primary/10 text-primary font-semibold"
                                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                            )}
                        >
                            <span className="flex items-center gap-2 truncate">
                                <Layers className="size-3.5 shrink-0" />
                                <span>Todos</span>
                            </span>
                            <span className="text-[10px] tabular-nums opacity-75">
                                {categories.reduce((acc, c) => acc + c.groups.length, 0)}
                            </span>
                        </button>

                        {categories.map((category) => {
                            const isSelected = effectiveCategoryKey === category.key;
                            const CategoryIcon = category.groups[0]?.icon ?? Layers;
                            return (
                                <button
                                    key={category.key}
                                    type="button"
                                    onClick={() => setSelectedCategoryKey(category.key)}
                                    className={cn(
                                        "flex w-full items-center justify-between rounded-sm px-2.5 py-2 text-left text-xs font-medium transition-colors",
                                        isSelected
                                            ? "bg-primary/10 text-primary font-semibold"
                                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                                    )}
                                >
                                    <span className="flex items-center gap-2 truncate">
                                        <CategoryIcon className="size-3.5 shrink-0" />
                                        <span className="truncate">{category.label}</span>
                                    </span>
                                    <span className="text-[10px] tabular-nums opacity-75">
                                        {category.groups.length}
                                    </span>
                                </button>
                            );
                        })}
                    </aside>
                )}

                <ScrollArea className="flex-1 max-h-[62vh]">
                    {flatGroups.length === 0 ? (
                        <div className="p-8 text-center text-sm text-muted-foreground">
                            Nenhum resultado encontrado.
                        </div>
                    ) : isSingleGroupView ? (
                        /* Categoria com 1 grupo e várias seções (ex: Cadastros, Backoffice, Conta): distribui as seções em grid equilibrado */
                        <nav aria-label="Navegação Principal" className="p-4 space-y-3">
                            <div className="flex items-center gap-2 border-b border-border/60 pb-2 text-sm font-semibold text-primary">
                                {React.createElement(flatGroups[0].icon, { className: "h-4 w-4" })}
                                <span>{flatGroups[0].label}</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
                                {flatGroups[0].sections.map((section) => (
                                    <div key={section.key} className="rounded-sm border border-border/60 bg-card/60 p-3 space-y-1.5">
                                        <h4
                                            className="font-semibold text-muted-foreground uppercase tracking-wider text-[10px]"
                                            id={`section-${section.key}`}
                                        >
                                            {section.label}
                                        </h4>
                                        <ul className="flex flex-col gap-0.5" aria-labelledby={`section-${section.key}`}>
                                            {section.items.map((item) => {
                                                const isActive = isItemActive(item.href, pathname, searchParams, item.exact);
                                                const ItemIcon = item.icon;
                                                return (
                                                    <li key={`${item.href}-${item.label}`}>
                                                        <Link
                                                            href={item.href}
                                                            onClick={onClose}
                                                            className={cn(
                                                                "flex items-center gap-2 px-2 py-1.5 rounded-sm text-xs transition-colors",
                                                                isActive
                                                                    ? "bg-primary/10 text-primary font-semibold"
                                                                    : "text-foreground/90 hover:bg-muted/70 hover:text-foreground"
                                                            )}
                                                            aria-current={isActive ? "page" : undefined}
                                                        >
                                                            {ItemIcon && <ItemIcon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                                                            <span className="truncate">
                                                                <Highlight text={item.label} highlight={search} />
                                                            </span>
                                                        </Link>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        </nav>
                    ) : (
                        /* Visão unificada em 3 colunas equilibradas sem faixas vazias */
                        <nav
                            aria-label="Navegação Principal"
                            className="columns-1 sm:columns-2 lg:columns-3 gap-4 p-4 [column-fill:_balance]"
                        >
                            {flatGroups.map((group) => {
                                const Icon = group.icon;
                                return (
                                    <div
                                        key={group.key}
                                        className="mb-4 break-inside-avoid rounded-sm border border-border/60 bg-card/60 p-3 space-y-2.5"
                                    >
                                        <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-1.5">
                                            <div className="flex items-center gap-1.5 text-primary font-semibold text-sm min-w-0">
                                                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                                <span className="truncate">{group.label}</span>
                                            </div>
                                            {effectiveCategoryKey === "ALL" && (
                                                <Badge variant="outline" className="rounded-sm text-[9px] font-medium uppercase shrink-0">
                                                    {group.categoryLabel}
                                                </Badge>
                                            )}
                                        </div>
                                        <div className="flex flex-col gap-2.5">
                                            {group.sections.map((section) => (
                                                <div key={section.key} className="flex flex-col gap-0.5">
                                                    <h4
                                                        className="font-medium text-muted-foreground uppercase tracking-wider text-[10px]"
                                                        id={`section-${section.key}`}
                                                    >
                                                        {section.label}
                                                    </h4>
                                                    <ul className="flex flex-col" aria-labelledby={`section-${section.key}`}>
                                                        {section.items.map((item) => {
                                                            const isActive = isItemActive(item.href, pathname, searchParams, item.exact);
                                                            const ItemIcon = item.icon;
                                                            return (
                                                                <li key={`${item.href}-${item.label}`}>
                                                                    <Link
                                                                        href={item.href}
                                                                        onClick={onClose}
                                                                        className={cn(
                                                                            "flex items-center gap-2 px-2 py-1 -mx-1 rounded-sm text-xs transition-colors",
                                                                            isActive
                                                                                ? "bg-primary/10 text-primary font-semibold"
                                                                                : "text-foreground/90 hover:bg-muted/70 hover:text-foreground"
                                                                        )}
                                                                        aria-current={isActive ? "page" : undefined}
                                                                    >
                                                                        {ItemIcon && <ItemIcon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                                                                        <span className="truncate">
                                                                            <Highlight text={item.label} highlight={search} />
                                                                        </span>
                                                                    </Link>
                                                                </li>
                                                            );
                                                        })}
                                                    </ul>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </nav>
                    )}
                </ScrollArea>
            </div>

            <div className="px-4 py-2.5 border-t border-border/60 bg-muted/20 text-[11px] text-muted-foreground flex justify-between items-center">
                <span>Navegue usando o teclado</span>
                <span className="flex gap-1 items-center">
                    <kbd className="px-1.5 py-0.5 rounded-sm border bg-background text-[10px]">Tab</kbd>
                    <kbd className="px-1.5 py-0.5 rounded-sm border bg-background text-[10px]">Enter</kbd>
                    <kbd className="px-1.5 py-0.5 rounded-sm border bg-background text-[10px]">Esc</kbd>
                </span>
            </div>
        </div>
    );
}
