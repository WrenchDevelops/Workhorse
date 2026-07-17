import { useAtomValue } from "@effect/atom-react";
import {
  ArchiveIcon,
  BotIcon,
  CheckSquareIcon,
  ChevronRightIcon,
  Grid2X2Icon,
  LandmarkIcon,
  SearchIcon,
  ShieldCheckIcon,
  SunIcon,
  ZapIcon,
} from "lucide-react";
import { useEffect, useState, type ComponentType } from "react";
import { Link, useLocation } from "@tanstack/react-router";

import { shortcutLabelForCommand } from "../../keybindings";
import { workhorseFetch, type WorkDashboard } from "../../lib/workhorseApi";
import { useTheme } from "../../hooks/useTheme";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { CommandCenterModeSwitcher } from "../CommandCenterModeSwitcher";
import { SidebarSettingsAvatarButton } from "../settings/SidebarSettingsAvatarButton";
import { Button } from "../ui/button";
import { CommandDialogTrigger } from "../ui/command";
import { Kbd } from "../ui/kbd";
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

type WorkPath =
  | "/work"
  | "/work/agents"
  | "/work/tasks"
  | "/work/approvals"
  | "/work/automations"
  | "/work/finance"
  | "/work/archive";

const NAV_ITEMS: ReadonlyArray<{
  label: string;
  to: WorkPath;
  icon: ComponentType<{ className?: string }>;
  count?: "approvals";
}> = [
  { label: "Today", to: "/work", icon: Grid2X2Icon },
  { label: "Agents", to: "/work/agents", icon: BotIcon },
  { label: "Tasks", to: "/work/tasks", icon: CheckSquareIcon },
  { label: "Approvals", to: "/work/approvals", icon: ShieldCheckIcon, count: "approvals" },
  { label: "Automations", to: "/work/automations", icon: ZapIcon },
  { label: "Finance", to: "/work/finance", icon: LandmarkIcon },
];

export function WorkSidebarNav() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, setOpenMobile } = useSidebar();
  const { setTheme, resolvedTheme } = useTheme();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const commandPaletteShortcutLabel = shortcutLabelForCommand(
    keybindings,
    "commandPalette.toggle",
    navigator.platform,
  );
  const [pendingApprovals, setPendingApprovals] = useState(0);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const dashboard = await workhorseFetch<WorkDashboard>("/agents/dashboard");
        if (active) setPendingApprovals(dashboard.counts.pendingApprovals);
      } catch {
        // The sidebar remains useful while the local Work service reconnects.
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const closeMobile = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <>
      <div className="px-3 pb-3 pt-0.5">
        <CommandCenterModeSwitcher activeMode="work" />
      </div>
      <SidebarContent className="gap-0 overflow-x-hidden">
        <SidebarGroup className="px-2 pt-2 pb-1">
          <SidebarMenu>
            <SidebarMenuItem>
              <CommandDialogTrigger
                render={
                  <SidebarMenuButton
                    size="sm"
                    className="gap-2 px-2 py-1.5 text-muted-foreground/70 hover:bg-accent hover:text-foreground focus-visible:ring-0"
                    data-testid="work-search-trigger"
                    aria-label="Search work"
                  />
                }
              >
                <SearchIcon className="size-3.5 text-muted-foreground" />
                <span className="flex-1 truncate text-left text-[13px] font-medium tracking-tight">
                  Search work
                </span>
                {commandPaletteShortcutLabel ? (
                  <Kbd className="h-4 min-w-0 rounded-sm px-1.5 text-[10px] font-medium">
                    {commandPaletteShortcutLabel}
                  </Kbd>
                ) : null}
              </CommandDialogTrigger>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup className="px-2 py-2">
          <SidebarGroupLabel className="p-0 pl-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
            Workspace
          </SidebarGroupLabel>
          <SidebarMenu className="gap-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.to;
              const count = item.count === "approvals" ? pendingApprovals : 0;
              return (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    size="sm"
                    isActive={active}
                    render={<Link to={item.to} onClick={closeMobile} />}
                    className="h-auto min-h-10 cursor-pointer gap-2 rounded-lg px-2 py-2 text-[13px] font-medium tracking-tight text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[active=true]:bg-accent data-[active=true]:text-foreground"
                  >
                    <Icon className="size-3.5 shrink-0 stroke-[2.25]" />
                    <span className="flex-1 truncate text-left">{item.label}</span>
                    {count > 0 ? (
                      <span className="min-w-5 rounded-full bg-primary/15 px-1.5 py-0.5 text-center text-[10px] font-semibold text-primary">
                        {count}
                      </span>
                    ) : null}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarSeparator className="mx-3 bg-border" />
      <SidebarFooter className="gap-1 p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              isActive={pathname === "/work/archive"}
              render={<Link to="/work/archive" onClick={closeMobile} />}
              className="h-9 cursor-pointer justify-between gap-2 rounded-lg px-2 text-[13px] font-medium tracking-tight text-muted-foreground hover:bg-accent hover:text-foreground data-[active=true]:bg-accent data-[active=true]:text-foreground"
            >
              <span className="flex items-center gap-2">
                <ArchiveIcon className="size-3.5 stroke-[2.25]" />
                <span>Archive</span>
              </span>
              <ChevronRightIcon className="size-3.5 opacity-50 stroke-[2.25]" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarSeparator className="mx-1 my-1 bg-border" />
        <div className="flex items-center justify-between gap-2 px-1 py-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 cursor-pointer gap-1.5 px-2 text-[13px] font-medium tracking-tight text-muted-foreground hover:text-foreground"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          >
            <SunIcon className="size-3.5 stroke-[2.25]" />
            Theme
          </Button>
          <SidebarSettingsAvatarButton />
        </div>
      </SidebarFooter>
    </>
  );
}
