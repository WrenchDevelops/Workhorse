import { useCallback, type ComponentType } from "react";
import {
  ArchiveIcon,
  ArrowLeftIcon,
  BellIcon,
  BotIcon,
  BrainIcon,
  CalendarClockIcon,
  GitBranchIcon,
  KeyboardIcon,
  Link2Icon,
  LandmarkIcon,
  PlugIcon,
  ScrollTextIcon,
  Settings2Icon,
  ShieldCheckIcon,
  StethoscopeIcon,
  UserRoundIcon,
} from "lucide-react";
import { useCanGoBack, useNavigate } from "@tanstack/react-router";

import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "../ui/sidebar";
import { SidebarSettingsAvatarButton } from "./SidebarSettingsAvatarButton";

export type SettingsSectionPath =
  | "/settings/account"
  | "/settings/general"
  | "/settings/keybindings"
  | "/settings/providers"
  | "/settings/integrations"
  | "/settings/finance"
  | "/settings/permissions"
  | "/settings/memory"
  | "/settings/notifications"
  | "/settings/automations"
  | "/settings/advanced"
  | "/settings/source-control"
  | "/settings/connections"
  | "/settings/archived"
  | "/settings/diagnostics";

type SettingsNavItem = {
  label: string;
  to: SettingsSectionPath;
  icon: ComponentType<{ className?: string }>;
};

type SettingsNavGroup = {
  label: string;
  items: ReadonlyArray<SettingsNavItem>;
};

/**
 * Settings IA: you → app prefs → agents/tools → workspace → system.
 * Diagnostics was previously only linked from General → About.
 */
export const SETTINGS_NAV_GROUPS: ReadonlyArray<SettingsNavGroup> = [
  {
    label: "You",
    items: [{ label: "Account", to: "/settings/account", icon: UserRoundIcon }],
  },
  {
    label: "App",
    items: [
      { label: "General", to: "/settings/general", icon: Settings2Icon },
      { label: "Keyboard", to: "/settings/keybindings", icon: KeyboardIcon },
    ],
  },
  {
    label: "Agents & tools",
    items: [
      { label: "Agents & Models", to: "/settings/providers", icon: BotIcon },
      { label: "Connections", to: "/settings/integrations", icon: PlugIcon },
      { label: "Finance Connections", to: "/settings/finance", icon: LandmarkIcon },
      { label: "Permissions", to: "/settings/permissions", icon: ShieldCheckIcon },
      { label: "Memory", to: "/settings/memory", icon: BrainIcon },
      { label: "Notifications", to: "/settings/notifications", icon: BellIcon },
      { label: "Automation Defaults", to: "/settings/automations", icon: CalendarClockIcon },
    ],
  },
  {
    label: "Workspace",
    items: [
      { label: "Source Control", to: "/settings/source-control", icon: GitBranchIcon },
      { label: "Remote Access", to: "/settings/connections", icon: Link2Icon },
      { label: "Archive", to: "/settings/archived", icon: ArchiveIcon },
    ],
  },
  {
    label: "System",
    items: [
      { label: "Advanced / Logs", to: "/settings/advanced", icon: ScrollTextIcon },
      { label: "Diagnostics", to: "/settings/diagnostics", icon: StethoscopeIcon },
    ],
  },
];

/** Flat list kept for callers that need every settings route. */
export const SETTINGS_NAV_ITEMS: ReadonlyArray<SettingsNavItem> = SETTINGS_NAV_GROUPS.flatMap(
  (group) => group.items,
);

export function SettingsSidebarNav({ pathname }: { pathname: string }) {
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();
  const { isMobile, setOpenMobile } = useSidebar();
  const handleSectionClick = useCallback(
    (to: SettingsSectionPath) => {
      if (isMobile) {
        setOpenMobile(false);
      }
      void navigate({ to, replace: true });
    },
    [isMobile, navigate, setOpenMobile],
  );
  const handleBackClick = useCallback(() => {
    if (isMobile) {
      setOpenMobile(false);
    }
    if (canGoBack) {
      window.history.back();
      return;
    }
    void navigate({ to: "/" });
  }, [canGoBack, isMobile, navigate, setOpenMobile]);

  return (
    <>
      <SidebarContent className="overflow-x-hidden">
        {SETTINGS_NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label} className="px-2 py-2">
            <SidebarGroupLabel className="px-2.5 text-[10px] font-medium tracking-[0.14em] text-muted-foreground/55 uppercase">
              {group.label}
            </SidebarGroupLabel>
            <SidebarMenu>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.to;
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      size="sm"
                      isActive={isActive}
                      className={
                        isActive
                          ? "gap-2.5 px-2.5 py-2 text-left text-[13px] font-medium text-primary"
                          : "gap-2.5 px-2.5 py-2 text-left text-[13px] text-muted-foreground/70 hover:text-foreground/80"
                      }
                      onClick={() => handleSectionClick(item.to)}
                    >
                      <Icon
                        className={
                          isActive
                            ? "size-4 shrink-0 text-primary"
                            : "size-4 shrink-0 text-muted-foreground/60"
                        }
                      />
                      <span className="truncate">{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarSeparator />
      <SidebarFooter className="p-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
          <SidebarMenu className="min-w-0">
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                className="gap-2 px-2 py-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={handleBackClick}
              >
                <ArrowLeftIcon className="size-4" />
                <span>Back</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <SidebarSettingsAvatarButton />
        </div>
      </SidebarFooter>
    </>
  );
}
