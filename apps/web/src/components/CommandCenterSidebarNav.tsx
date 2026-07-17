import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpDownIcon,
  ChevronRightIcon,
  CopyIcon,
  EllipsisIcon,
  MessageSquareIcon,
  MessageSquarePlusIcon,
  PencilIcon,
  PinIcon,
  SearchIcon,
  Share2Icon,
  SunIcon,
  Trash2Icon,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import type React from "react";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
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
} from "./ui/sidebar";
import { Button } from "./ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "./ui/dialog";
import { Kbd } from "./ui/kbd";
import { CommandDialogTrigger } from "./ui/command";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "./ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";
import { toastManager } from "./ui/toast";
import { CommandCenterModeSwitcher } from "./CommandCenterModeSwitcher";
import { SidebarProviderUpdatePill } from "./sidebar/SidebarProviderUpdatePill";
import { SidebarUpdatePill } from "./sidebar/SidebarUpdatePill";
import { SidebarSettingsAvatarButton } from "./settings/SidebarSettingsAvatarButton";
import { useTheme } from "../hooks/useTheme";
import { shortcutLabelForCommand } from "../keybindings";
import { primaryServerKeybindingsAtom } from "../state/server";
import {
  archiveCommandCenterChat,
  deleteCommandCenterChat,
  duplicateCommandCenterChat,
  renameCommandCenterChat,
  restoreCommandCenterChat,
  setActiveCommandCenterChatId,
  startNewCommandCenterChat,
  toggleCommandCenterChatPinned,
  useCommandCenterChats,
  type CommandCenterChat,
} from "../commandCenterChats";
import { cn } from "~/lib/utils";
import type { CommandCenterMode } from "~/commandCenterMode";

export function CommandCenterSidebarNav({ activeMode }: { activeMode: CommandCenterMode }) {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const { setTheme, resolvedTheme } = useTheme();
  const chatState = useCommandCenterChats();
  const [openMenuChatId, setOpenMenuChatId] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const commandPaletteShortcutLabel = shortcutLabelForCommand(
    keybindings,
    "commandPalette.toggle",
    navigator.platform,
  );

  const handleNewChat = useCallback(() => {
    startNewCommandCenterChat();
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/" });
  }, [isMobile, navigate, setOpenMobile]);

  const visibleChats = useMemo(
    () => chatState.chats.filter((chat) => !chatState.archivedChatIds.includes(chat.id)),
    [chatState.archivedChatIds, chatState.chats],
  );
  const pinnedChats = useMemo(() => {
    const byId = new Map(visibleChats.map((chat) => [chat.id, chat]));
    return chatState.pinnedChatIds.flatMap((id) => {
      const chat = byId.get(id);
      return chat ? [chat] : [];
    });
  }, [chatState.pinnedChatIds, visibleChats]);
  const recentChats = useMemo(
    () => visibleChats.filter((chat) => !chatState.pinnedChatIds.includes(chat.id)),
    [chatState.pinnedChatIds, visibleChats],
  );
  const archivedChats = useMemo(
    () => chatState.chats.filter((chat) => chatState.archivedChatIds.includes(chat.id)),
    [chatState.archivedChatIds, chatState.chats],
  );

  const shareChat = useCallback(async (chat: CommandCenterChat) => {
    const text = chat.messages.map((message) => `${message.role}: ${message.content}`).join("\n\n");
    try {
      if (navigator.share) {
        await navigator.share({ title: chat.title, text });
        return;
      }
      await navigator.clipboard?.writeText(text || chat.title);
      toastForChatAction("Share copied");
    } catch {
      toastForChatAction("Could not share chat");
    }
  }, []);

  const renderChatRow = (chat: CommandCenterChat) => (
    <CommandCenterChatRow
      key={chat.id}
      chat={chat}
      isActive={chat.id === chatState.activeChatId}
      isMenuOpen={openMenuChatId === chat.id}
      isMobile={isMobile}
      isPinned={chatState.pinnedChatIds.includes(chat.id)}
      onArchive={() => {
        archiveCommandCenterChat(chat.id);
        setOpenMenuChatId(null);
      }}
      onDelete={() => {
        deleteCommandCenterChat(chat.id);
        setOpenMenuChatId(null);
      }}
      onDuplicate={() => {
        const duplicate = duplicateCommandCenterChat(chat.id);
        setOpenMenuChatId(null);
        if (duplicate) {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/" });
        }
      }}
      onMenuOpenChange={(open) => setOpenMenuChatId(open ? chat.id : null)}
      onOpen={() => {
        setActiveCommandCenterChatId(chat.id);
        if (isMobile) setOpenMobile(false);
        void navigate({ to: "/" });
      }}
      onTogglePinned={() => {
        toggleCommandCenterChatPinned(chat.id);
        setOpenMenuChatId(null);
      }}
      onRename={() => {
        const nextTitle = window.prompt("Rename chat", chat.title);
        if (nextTitle !== null) renameCommandCenterChat(chat.id, nextTitle);
        setOpenMenuChatId(null);
      }}
      onShare={() => {
        void shareChat(chat);
        setOpenMenuChatId(null);
      }}
    />
  );

  return (
    <>
      <div className="px-3 pb-3 pt-0.5">
        <CommandCenterModeSwitcher activeMode={activeMode} />
      </div>
      <SidebarContent className="gap-0">
        <SidebarGroup className="px-2 pt-2 pb-1">
          <SidebarMenu>
            <SidebarMenuItem>
              <CommandDialogTrigger
                render={
                  <SidebarMenuButton
                    size="sm"
                    className="gap-2 px-2 py-1.5 text-muted-foreground/70 hover:bg-accent hover:text-foreground focus-visible:ring-0"
                    data-testid="command-center-search-chats-trigger"
                    aria-label="Search chats"
                  />
                }
              >
                <SearchIcon className="size-3.5 text-muted-foreground" />
                <span className="flex-1 truncate text-left text-[13px] font-medium tracking-tight">
                  Search chats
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
          <div className="mb-1 flex items-center justify-between pl-2 pr-1.5">
            <SidebarGroupLabel className="p-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
              Chats
            </SidebarGroupLabel>
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label="Sort chats"
                      className="inline-flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-md px-[calc(--spacing(1)-1px)] text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
                    />
                  }
                >
                  <ArrowUpDownIcon className="size-3.5 stroke-[2.25]" />
                </TooltipTrigger>
                <TooltipPopup side="right">Sort chats</TooltipPopup>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label="New chat"
                      className="inline-flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-md px-[calc(--spacing(1)-1px)] text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
                      onClick={handleNewChat}
                    />
                  }
                >
                  <MessageSquarePlusIcon className="size-3.5 stroke-[2.25]" />
                </TooltipTrigger>
                <TooltipPopup side="right">New chat</TooltipPopup>
              </Tooltip>
            </div>
          </div>

          {visibleChats.length === 0 ? (
            <div className="px-2 py-8 text-center text-[13px] font-medium tracking-tight text-muted-foreground/70">
              No chats yet
            </div>
          ) : (
            <div className="space-y-3">
              {pinnedChats.length > 0 ? (
                <div>
                  <div className="mb-1 flex items-center gap-1.5 px-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                    <PinIcon className="size-3" />
                    Pinned
                  </div>
                  <SidebarMenu className="gap-0.5">{pinnedChats.map(renderChatRow)}</SidebarMenu>
                </div>
              ) : null}
              {recentChats.length > 0 ? (
                <div>
                  {pinnedChats.length > 0 ? (
                    <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                      Recent
                    </div>
                  ) : null}
                  <SidebarMenu className="gap-0.5">{recentChats.map(renderChatRow)}</SidebarMenu>
                </div>
              ) : null}
            </div>
          )}
        </SidebarGroup>
      </SidebarContent>

      <SidebarSeparator className="mx-3 bg-border" />
      <SidebarFooter className="gap-1 p-2">
        <SidebarProviderUpdatePill />
        <SidebarUpdatePill />
        <SidebarMenu className="gap-0.5">
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              className="h-9 cursor-pointer justify-between gap-2 rounded-lg px-2 text-muted-foreground transition-colors duration-150 ease-out hover:bg-accent hover:text-foreground motion-reduce:transition-none"
              onClick={() => setArchiveOpen(true)}
            >
              <span className="flex items-center gap-2">
                <ArchiveIcon className="size-3.5 stroke-[2.25]" />
                <span className="text-[13px] font-medium tracking-tight">Archive</span>
              </span>
              <span className="flex items-center gap-1.5">
                {archivedChats.length > 0 ? (
                  <span className="text-[11px] text-muted-foreground/70">{archivedChats.length}</span>
                ) : null}
                <ChevronRightIcon className="size-3.5 opacity-50 stroke-[2.25]" />
              </span>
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
            aria-label="Toggle theme"
          >
            <SunIcon className="size-3.5 stroke-[2.25]" />
            Theme
          </Button>
          <SidebarSettingsAvatarButton />
        </div>
      </SidebarFooter>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogPopup>
          <DialogPanel className="w-[min(520px,calc(100vw-2rem))] p-0">
            <DialogHeader className="border-b border-border/70 px-4 py-3">
              <DialogTitle>Archive</DialogTitle>
            </DialogHeader>
            <div className="max-h-[60vh] overflow-y-auto p-2">
              {archivedChats.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm text-muted-foreground">
                  No archived chats.
                </div>
              ) : (
                archivedChats.map((chat) => (
                  <div
                    key={chat.id}
                    className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-accent/70"
                  >
                    <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{chat.title}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {formatChatTimestamp(chat.updatedAt)}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1.5 px-2"
                      onClick={() => restoreCommandCenterChat(chat.id)}
                    >
                      <ArchiveRestoreIcon className="size-3.5" />
                      Restore
                    </Button>
                  </div>
                ))
              )}
            </div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function CommandCenterChatRow(props: {
  chat: CommandCenterChat;
  isActive: boolean;
  isMenuOpen: boolean;
  isMobile: boolean;
  isPinned: boolean;
  onArchive: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onMenuOpenChange: (open: boolean) => void;
  onOpen: () => void;
  onRename: () => void;
  onShare: () => void;
  onTogglePinned: () => void;
}) {
  const longPressTimeoutRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimeoutRef.current !== null) {
      window.clearTimeout(longPressTimeoutRef.current);
      longPressTimeoutRef.current = null;
    }
  };

  return (
    <SidebarMenuItem className="group/chat-row relative transition-all duration-200 ease-out">
      <SidebarMenuButton
        size="sm"
        isActive={props.isActive}
        className={cn(
          "h-auto min-h-10 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-muted-foreground transition-[background-color,color,box-shadow,transform,padding] duration-150 ease-out hover:bg-accent hover:text-foreground hover:shadow-sm data-[active=true]:bg-accent data-[active=true]:text-foreground motion-reduce:transition-none",
          // Reserve space for row actions only while they are visible.
          props.isMobile
            ? "pr-10"
            : props.isMenuOpen
              ? "pr-24"
              : "pr-2 group-hover/chat-row:pr-24 group-focus-within/chat-row:pr-24",
        )}
        onClick={(event) => {
          if (longPressTriggeredRef.current) {
            event.preventDefault();
            longPressTriggeredRef.current = false;
            return;
          }
          props.onOpen();
        }}
        onPointerDown={() => {
          if (!props.isMobile) return;
          clearLongPress();
          longPressTimeoutRef.current = window.setTimeout(() => {
            longPressTriggeredRef.current = true;
            props.onMenuOpenChange(true);
          }, 520);
        }}
        onPointerLeave={clearLongPress}
        onPointerUp={clearLongPress}
        onPointerCancel={clearLongPress}
      >
        <MessageSquareIcon className="mt-0.5 size-3.5 shrink-0 stroke-[2.25]" />
        <span className="min-w-0 flex-1 text-left">
          <span className="flex min-w-0 items-center gap-1.5">
            {props.isPinned ? <PinIcon className="size-3 shrink-0 text-muted-foreground/80" /> : null}
            <span className="block truncate text-[13px] font-medium tracking-tight">
              {props.chat.title}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground/70">
            {formatChatTimestamp(props.chat.updatedAt)}
            {props.chat.model ? ` - ${props.chat.model}` : ""}
          </span>
        </span>
      </SidebarMenuButton>
      <div
        className={cn(
          "absolute right-1.5 top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-[opacity,transform] duration-200 ease-out group-hover/chat-row:opacity-100 group-focus-within/chat-row:opacity-100",
          props.isMobile && "opacity-100",
          props.isMenuOpen && "opacity-100",
        )}
      >
        {!props.isMobile ? (
          <>
            <ChatRowIconButton
              label={props.isPinned ? "Unpin" : "Pin"}
              onClick={props.onTogglePinned}
              active={props.isPinned}
            >
              <PinIcon className={cn("size-3.5", props.isPinned && "fill-current")} />
            </ChatRowIconButton>
            <ChatRowIconButton label="Archive" onClick={props.onArchive}>
              <ArchiveIcon className="size-3.5" />
            </ChatRowIconButton>
          </>
        ) : null}
        <Menu open={props.isMenuOpen} onOpenChange={props.onMenuOpenChange}>
          <MenuTrigger
            aria-label={`Open actions for ${props.chat.title}`}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground/70 outline-none transition-colors duration-150 ease-out hover:bg-background/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-background/70 data-[popup-open]:text-foreground"
            onClick={(event) => event.stopPropagation()}
          >
            <EllipsisIcon className="size-4" />
          </MenuTrigger>
          <MenuPopup
            align="end"
            side="right"
            sideOffset={8}
            className="min-w-52 rounded-2xl border-border/70 bg-popover/98 p-1 shadow-[0_22px_70px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.055)] backdrop-blur-xl ring-1 ring-white/[0.03] transition-[opacity,scale] duration-150 ease-out before:rounded-[calc(1rem-1px)] data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0"
          >
            <MenuItem className="h-9 cursor-pointer rounded-xl px-2.5 text-[13px] font-medium tracking-tight data-highlighted:bg-accent/80" onClick={props.onRename}>
              <PencilIcon className="size-4 text-muted-foreground" />
              <span className="flex-1">Rename Chat</span>
            </MenuItem>
            <MenuItem className="h-9 cursor-pointer rounded-xl px-2.5 text-[13px] font-medium tracking-tight data-highlighted:bg-accent/80" onClick={props.onDuplicate}>
              <CopyIcon className="size-4 text-muted-foreground" />
              <span className="flex-1">Duplicate Chat</span>
            </MenuItem>
            <MenuItem className="h-9 cursor-pointer rounded-xl px-2.5 text-[13px] font-medium tracking-tight data-highlighted:bg-accent/80" onClick={props.onShare}>
              <Share2Icon className="size-4 text-muted-foreground" />
              <span className="flex-1">Share Chat</span>
            </MenuItem>
            <MenuSeparator className="mx-2 my-1.5 bg-border/70" />
            <MenuItem className="h-9 cursor-pointer rounded-xl px-2.5 text-[13px] font-medium tracking-tight data-highlighted:bg-accent/80" onClick={props.onTogglePinned}>
              <PinIcon className={cn("size-4 text-muted-foreground", props.isPinned && "fill-current text-primary")} />
              <span className="flex-1">{props.isPinned ? "Unpin Chat" : "Pin Chat"}</span>
            </MenuItem>
            <MenuItem className="h-9 cursor-pointer rounded-xl px-2.5 text-[13px] font-medium tracking-tight data-highlighted:bg-accent/80" onClick={props.onArchive}>
              <ArchiveIcon className="size-4 text-muted-foreground" />
              <span className="flex-1">Archive Chat</span>
            </MenuItem>
            <MenuSeparator className="mx-2 my-1.5 bg-border/70" />
            <MenuItem
              variant="destructive"
              className="h-9 cursor-pointer rounded-xl px-2.5 text-[13px] font-medium tracking-tight text-destructive data-highlighted:bg-destructive/10 data-highlighted:text-destructive"
              onClick={props.onDelete}
            >
              <Trash2Icon className="size-4 text-current" />
              <span className="flex-1">Delete Chat</span>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </SidebarMenuItem>
  );
}

function ChatRowIconButton({
  active = false,
  children,
  label,
  onClick,
}: {
  active?: boolean;
  children: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className={cn(
              "inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground/70 outline-none transition-colors duration-150 ease-out hover:bg-background/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              active && "text-primary hover:text-primary",
            )}
            onClick={(event) => {
              event.stopPropagation();
              onClick();
            }}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup side="top">{label}</TooltipPopup>
    </Tooltip>
  );
}

function toastForChatAction(message: string): void {
  toastManager.add({
    type: "success",
    title: message,
  });
}

function formatChatTimestamp(value: number): string {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}
