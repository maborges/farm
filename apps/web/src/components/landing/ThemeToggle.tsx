"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";

const emptySubscribe = () => () => {};

/**
 * Botão de alternância de tema claro/escuro para a landing page.
 */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  if (!mounted) {
    return (
      <Button variant="outline" size="sm" className="size-8 rounded-sm p-0" aria-label="Carregando tema">
        <Sun className="size-4 shrink-0 opacity-40" />
      </Button>
    );
  }

  const isDark = theme === "dark";

  return (
    <Button
      variant="outline"
      size="sm"
      className="size-8 rounded-sm p-0"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label="Alternar tema escuro/claro"
    >
      {isDark ? (
        <Sun className="size-4 shrink-0 transition-transform duration-200" />
      ) : (
        <Moon className="size-4 shrink-0 transition-transform duration-200" />
      )}
    </Button>
  );
}
