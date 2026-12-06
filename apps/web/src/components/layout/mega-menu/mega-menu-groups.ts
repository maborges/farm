import { ShieldCheck, Settings } from "lucide-react";
import type {
  BackofficeSection,
  SidebarMenuItem,
  SidebarModuleGroup,
  SidebarSection,
} from "@/lib/sidebar-config";

export interface MegaMenuCategory {
  key: string;
  label: string;
  groups: SidebarModuleGroup[];
}

interface BuildMegaMenuCategoriesParams {
  moduleGroups: SidebarModuleGroup[];
  coreSections?: SidebarSection[];
  backofficeSections?: BackofficeSection[];
  accessItems?: SidebarMenuItem[];
  settingsItems?: SidebarMenuItem[];
  search: string;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function filterGroupsByTerm(groups: SidebarModuleGroup[], term: string): SidebarModuleGroup[] {
  if (!term) return groups;

  return groups
    .map((group) => {
      const matchedSections = group.sections
        .map((section) => {
          const matchedItems = section.items.filter(
            (item) =>
              item.label.toLowerCase().includes(term) ||
              section.label.toLowerCase().includes(term) ||
              group.label.toLowerCase().includes(term),
          );
          return { ...section, items: matchedItems };
        })
        .filter((section) => section.items.length > 0);

      return { ...group, sections: matchedSections };
    })
    .filter((group) => group.sections.length > 0);
}

export function buildMegaMenuCategories({
  moduleGroups,
  coreSections = [],
  backofficeSections = [],
  accessItems = [],
  settingsItems = [],
  search,
}: BuildMegaMenuCategoriesParams): MegaMenuCategory[] {
  const term = search.trim().toLowerCase();

  const cadastrosGroup: SidebarModuleGroup | null =
    coreSections.length > 0
      ? {
          key: "CADASTROS",
          label: "Cadastros",
          icon: coreSections[0].icon,
          category: "operacional",
          sections: coreSections,
        }
      : null;

  const operacionalGroups = moduleGroups.filter((group) => group.category === "operacional");
  const controleGroups = moduleGroups.filter((group) => group.category === "controle");

  const backofficeGroup: SidebarModuleGroup | null =
    backofficeSections.length > 0
      ? {
          key: "BACKOFFICE",
          label: "Administração SaaS",
          icon: ShieldCheck,
          category: "controle",
          sections: backofficeSections.map((section) => ({
            key: section.key,
            label: section.label,
            icon: section.icon,
            items: section.items,
          })),
        }
      : null;

  const footerGroup: SidebarModuleGroup | null =
    accessItems.length > 0 || settingsItems.length > 0
      ? {
          key: "footer-conta",
          label: "Acessos e Configurações",
          icon: Settings,
          category: "controle",
          moduleId: "CORE",
          sections: [
            ...(accessItems.length > 0
              ? [{ key: "footer-acessos", label: "Gestão de Acessos", icon: Settings, items: accessItems }]
              : []),
            ...(settingsItems.length > 0
              ? [{ key: "footer-config", label: "Configurações", icon: Settings, items: settingsItems }]
              : []),
          ],
        }
      : null;

  const rawCategories: MegaMenuCategory[] = [
    ...(cadastrosGroup ? [{ key: "cat-cadastros", label: "Cadastros", groups: [cadastrosGroup] }] : []),
    ...(operacionalGroups.length > 0
      ? [{ key: "cat-operacional", label: "Operacional", groups: operacionalGroups }]
      : []),
    ...(controleGroups.length > 0
      ? [{ key: "cat-controle", label: "Controle", groups: controleGroups }]
      : []),
    ...(backofficeGroup
      ? [{ key: "cat-backoffice", label: "Administração SaaS", groups: [backofficeGroup] }]
      : []),
    ...(footerGroup
      ? [{ key: "cat-conta", label: "Conta & Configurações", groups: [footerGroup] }]
      : []),
  ];

  return rawCategories
    .map((category) => ({
      ...category,
      groups: filterGroupsByTerm(category.groups, term),
    }))
    .filter((category) => category.groups.length > 0);
}
