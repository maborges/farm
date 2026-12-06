"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { AppWindow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { useVisibleNavigation } from "@/hooks/use-visible-navigation";
import { MegaMenuDesktop } from "./mega-menu-desktop";
import { MegaMenuMobile } from "./mega-menu-mobile";

interface MegaMenuTriggerProps extends React.ComponentPropsWithoutRef<typeof Button> {
    isOpen: boolean;
}

const MegaMenuTrigger = React.forwardRef<HTMLButtonElement, MegaMenuTriggerProps>(
    ({ isOpen, ...props }, ref) => (
        <Button
            ref={ref}
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0 rounded-sm border-border text-primary shrink-0"
            aria-expanded={isOpen}
            aria-controls="app-mega-menu-panel"
            aria-label="Abrir Mega Menu"
            {...props}
        >
            <AppWindow className="h-4 w-4" />
            <span className="sr-only">Abrir Mega Menu</span>
        </Button>
    )
);
MegaMenuTrigger.displayName = "MegaMenuTrigger";

export function AppMegaMenu() {
    const pathname = usePathname();
    const isMobile = useIsMobile();
    const {
        moduleGroups,
        coreSections,
        backofficeSections,
        accessItems,
        settingsItems,
        searchParams,
    } = useVisibleNavigation();

    const currentRouteKey = `${pathname}?${searchParams.toString()}`;
    const [openForRoute, setOpenForRoute] = useState<string | null>(null);
    const isOpen = openForRoute === currentRouteKey;
    const handleOpenChange = (nextOpen: boolean) => {
        setOpenForRoute(nextOpen ? currentRouteKey : null);
    };

    if (isMobile) {
        return (
            <Sheet open={isOpen} onOpenChange={handleOpenChange}>
                <SheetTrigger asChild>
                    <MegaMenuTrigger isOpen={isOpen} />
                </SheetTrigger>
                <SheetContent side="left" className="w-[85vw] max-w-[320px] p-0 flex flex-col" id="app-mega-menu-panel">
                    <MegaMenuMobile
                        moduleGroups={moduleGroups}
                        coreSections={coreSections}
                        backofficeSections={backofficeSections}
                        accessItems={accessItems}
                        settingsItems={settingsItems}
                        pathname={pathname}
                        searchParams={searchParams}
                        onClose={() => setOpenForRoute(null)}
                    />
                </SheetContent>
            </Sheet>
        );
    }

    return (
        <Popover open={isOpen} onOpenChange={handleOpenChange}>
            <PopoverTrigger asChild>
                <MegaMenuTrigger isOpen={isOpen} />
            </PopoverTrigger>
            <PopoverContent
                id="app-mega-menu-panel"
                className="w-[95vw] max-w-[1040px] p-0 shadow-lg border-muted overflow-hidden"
                align="start"
                sideOffset={8}
            >
                <MegaMenuDesktop
                    moduleGroups={moduleGroups}
                    coreSections={coreSections}
                    backofficeSections={backofficeSections}
                    accessItems={accessItems}
                    settingsItems={settingsItems}
                    pathname={pathname}
                    searchParams={searchParams}
                    onClose={() => setOpenForRoute(null)}
                />
            </PopoverContent>
        </Popover>
    );
}
