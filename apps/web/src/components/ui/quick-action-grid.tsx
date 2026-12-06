"use client";

import * as React from "react";
import Link from "next/link";
import { type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export interface QuickActionItem {
  id?: string;
  title: string;
  description: string;
  icon: LucideIcon | React.ComponentType<{ className?: string }>;
  href?: string;
  onClick?: () => void;
  badge?: string | number | null;
  badgeVariant?: "default" | "secondary" | "destructive" | "outline";
}

export interface QuickActionGridProps {
  actions: QuickActionItem[];
  label?: string;
  columnsClassName?: string;
  className?: string;
  layout?: "grid" | "centered";
}

export function QuickActionGrid({
  actions,
  label = "Comandos Rápidos",
  columnsClassName = "grid-cols-2 sm:grid-cols-4 lg:grid-cols-8",
  className,
  layout = "grid",
}: QuickActionGridProps) {
  const isCentered = layout === "centered";

  return (
    <div className={cn("space-y-3", className)}>
      {isCentered && (
        <style>{`
          .quick-action-item {
            width: calc((100% - 14px) / 2);
            max-width: calc((100% - 14px) / 2);
            flex: 0 0 calc((100% - 14px) / 2);
            height: 108px;
            min-height: 108px;
            max-height: 108px;
            box-sizing: border-box;
          }
          .quick-action-item > * {
            width: 100% !important;
            height: 100% !important;
            display: flex !important;
          }
          @media (min-width: 640px) {
            .quick-action-item {
              width: calc((100% - 28px) / 3);
              max-width: calc((100% - 28px) / 3);
              flex: 0 0 calc((100% - 28px) / 3);
            }
          }
          @media (min-width: 1024px) {
            .quick-action-item {
              width: calc((100% - 70px) / 6);
              max-width: calc((100% - 70px) / 6);
              flex: 0 0 calc((100% - 70px) / 6);
            }
          }
        `}</style>
      )}

      {label && (
        <h3 className="text-sm font-medium text-muted-foreground">
          {label}
        </h3>
      )}

      <div
        className={
          isCentered
            ? "flex flex-wrap justify-center gap-3.5"
            : cn("grid gap-3.5", columnsClassName)
        }
      >
        {actions.map((action, idx) => {
          const Icon = action.icon;
          const key = action.id ?? `${action.title}-${action.href ?? idx}`;

          const innerContent = (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 px-2 py-3">
              <div className="relative flex items-center justify-center">
                <Icon className="size-6 stroke-[1.6] text-primary transition-transform duration-150 group-hover:scale-105 shrink-0" />
                {action.badge ? (
                  <Badge
                    variant={action.badgeVariant ?? "secondary"}
                    className="absolute -top-2 -right-3.5 text-[10px] px-1.5 py-0 h-4 rounded-sm font-medium truncate max-w-[65px]"
                  >
                    {action.badge}
                  </Badge>
                ) : null}
              </div>
              <span className="font-medium text-[13px] leading-tight text-foreground group-hover:text-primary transition-colors duration-150 text-center line-clamp-2">
                {action.title}
              </span>
            </div>
          );

          const buttonClassName =
            "w-full h-full min-h-[108px] p-2 flex flex-col items-center justify-center text-center rounded-2xl border border-border bg-gradient-to-b from-card to-muted/35 ring-1 ring-inset ring-white/70 dark:ring-white/10 shadow-[0_3px_0_0_hsl(var(--border)),0_6px_14px_-4px_rgb(0_0_0/0.08)] hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_4px_0_0_hsl(var(--primary)/0.35),0_10px_20px_-6px_hsl(var(--primary)/0.18)] active:translate-y-[2px] active:shadow-[0_1px_0_0_hsl(var(--border))] transition-[transform,box-shadow,border-color] duration-150 ease-out group relative overflow-hidden";

          return (
            <div
              key={key}
              className={isCentered ? "quick-action-item" : undefined}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  {action.href ? (
                    action.href.startsWith("#") ? (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className={buttonClassName}
                        style={{ width: "100%", height: "100%" }}
                      >
                        <a href={action.href} style={{ width: "100%", height: "100%" }}>
                          {innerContent}
                        </a>
                      </Button>
                    ) : (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className={buttonClassName}
                        style={{ width: "100%", height: "100%" }}
                      >
                        <Link href={action.href} style={{ width: "100%", height: "100%" }}>
                          {innerContent}
                        </Link>
                      </Button>
                    )
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={action.onClick}
                      className={buttonClassName}
                      style={{ width: "100%", height: "100%" }}
                    >
                      {innerContent}
                    </Button>
                  )}
                </TooltipTrigger>
                <TooltipContent
                  side="top"
                  className="max-w-[220px] text-center text-xs p-2.5 rounded-sm border border-border/80 bg-popover text-popover-foreground shadow-lg dark:bg-card dark:text-foreground"
                >
                  <p className="text-xs leading-relaxed font-normal">{action.description}</p>
                </TooltipContent>
              </Tooltip>
            </div>
          );
        })}
      </div>
    </div>
  );
}

