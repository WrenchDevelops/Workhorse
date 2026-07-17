import {
  type EnvironmentId,
  type EditorId,
  type ProjectScript,
  type ResolvedKeybindingsConfig,
  type ThreadId,
} from "@t3tools/contracts";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EllipsisIcon, PencilIcon, PinIcon, Share2Icon, Trash2Icon } from "lucide-react";
import { memo, useCallback, useState } from "react";
import GitActionsControl from "../GitActionsControl";
import { type DraftId } from "~/composerDraftStore";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import ProjectScriptsControl, {
  type NewProjectScriptInput,
  type ProjectScriptActionResult,
} from "../ProjectScriptsControl";
import { OpenInPicker } from "./OpenInPicker";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useAtomCommand } from "../../state/use-atom-command";
import { threadEnvironment } from "../../state/threads";
import { useThreadActions } from "../../hooks/useThreadActions";
import { isAtomCommandInterrupted, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  isCodeThreadPinned,
  toggleCodeThreadPinned,
  useCodePinnedThreadKeys,
} from "../../codePinnedThreads";
import { cn } from "~/lib/utils";

interface ChatHeaderProps {
  activeThreadEnvironmentId: EnvironmentId;
  activeThreadId: ThreadId;
  draftId?: DraftId;
  activeThreadTitle: string;
  activeProjectName: string | undefined;
  openInCwd: string | null;
  activeProjectScripts: ReadonlyArray<ProjectScript> | undefined;
  preferredScriptId: string | null;
  keybindings: ResolvedKeybindingsConfig;
  availableEditors: ReadonlyArray<EditorId>;
  rightPanelOpen: boolean;
  gitCwd: string | null;
  onRunProjectScript: (script: ProjectScript) => void;
  onAddProjectScript: (input: NewProjectScriptInput) => Promise<ProjectScriptActionResult>;
  onUpdateProjectScript: (
    scriptId: string,
    input: NewProjectScriptInput,
  ) => Promise<ProjectScriptActionResult>;
  onDeleteProjectScript: (scriptId: string) => Promise<ProjectScriptActionResult>;
}

export function shouldShowOpenInPicker(input: {
  readonly activeProjectName: string | undefined;
  readonly activeThreadEnvironmentId: EnvironmentId;
  readonly primaryEnvironmentId: EnvironmentId | null;
}): boolean {
  return (
    Boolean(input.activeProjectName) &&
    input.primaryEnvironmentId !== null &&
    input.activeThreadEnvironmentId === input.primaryEnvironmentId
  );
}

export const ChatHeader = memo(function ChatHeader({
  activeThreadEnvironmentId,
  activeThreadId,
  draftId,
  activeThreadTitle,
  activeProjectName,
  openInCwd,
  activeProjectScripts,
  preferredScriptId,
  keybindings,
  availableEditors,
  rightPanelOpen,
  gitCwd,
  onRunProjectScript,
  onAddProjectScript,
  onUpdateProjectScript,
  onDeleteProjectScript,
}: ChatHeaderProps) {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const [menuOpen, setMenuOpen] = useState(false);
  const updateThreadMetadata = useAtomCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const { confirmAndDeleteThread } = useThreadActions();
  const activeThreadRef = scopeThreadRef(activeThreadEnvironmentId, activeThreadId);
  const activeThreadKey = scopedThreadKey(activeThreadRef);
  useCodePinnedThreadKeys();
  const pinned = isCodeThreadPinned(activeThreadKey);
  const showOpenInPicker = shouldShowOpenInPicker({
    activeProjectName,
    activeThreadEnvironmentId,
    primaryEnvironmentId,
  });
  const handleTogglePinned = useCallback(() => {
    toggleCodeThreadPinned(activeThreadKey);
    setMenuOpen(false);
  }, [activeThreadKey]);
  const handleShare = useCallback(async () => {
    const path = `/${activeThreadEnvironmentId}/${activeThreadId}`;
    const url = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
    try {
      await navigator.clipboard?.writeText(url);
      toastManager.add(stackedThreadToast({ type: "success", title: "Chat link copied" }));
    } catch {
      toastManager.add(stackedThreadToast({ type: "error", title: "Could not copy chat link" }));
    }
    setMenuOpen(false);
  }, [activeThreadEnvironmentId, activeThreadId]);
  const handleRename = useCallback(() => {
    const nextTitle = window.prompt("Rename chat", activeThreadTitle);
    if (nextTitle === null || nextTitle.trim().length === 0) {
      setMenuOpen(false);
      return;
    }
    void (async () => {
      const result = await updateThreadMetadata({
        environmentId: activeThreadEnvironmentId,
        input: { threadId: activeThreadId, title: nextTitle.trim() },
      });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: "Failed to rename chat",
            description: error instanceof Error ? error.message : "An error occurred.",
          }),
        );
      }
    })();
    setMenuOpen(false);
  }, [activeThreadEnvironmentId, activeThreadId, activeThreadTitle, updateThreadMetadata]);
  const handleDelete = useCallback(() => {
    void confirmAndDeleteThread(activeThreadRef);
    setMenuOpen(false);
  }, [activeThreadRef, confirmAndDeleteThread]);
  return (
    <div className="@container/header-actions flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden sm:gap-3">
        <Tooltip>
          <TooltipTrigger
            render={
              <h2
                aria-label={activeThreadTitle}
                className="min-w-0 flex-1 truncate text-sm font-medium text-foreground"
              >
                {activeThreadTitle}
              </h2>
            }
          />
          <TooltipPopup side="top">{activeThreadTitle}</TooltipPopup>
        </Tooltip>
      </div>
      <div
        data-chat-header-actions
        className={cn(
          "flex shrink-0 items-center justify-end gap-2 @3xl/header-actions:gap-3",
          rightPanelOpen ? "pr-0" : "pr-16",
        )}
      >
        {activeProjectScripts && (
          <ProjectScriptsControl
            scripts={activeProjectScripts}
            keybindings={keybindings}
            preferredScriptId={preferredScriptId}
            onRunScript={onRunProjectScript}
            onAddScript={onAddProjectScript}
            onUpdateScript={onUpdateProjectScript}
            onDeleteScript={onDeleteProjectScript}
          />
        )}
        {showOpenInPicker && (
          <OpenInPicker
            environmentId={activeThreadEnvironmentId}
            keybindings={keybindings}
            availableEditors={availableEditors}
            openInCwd={openInCwd}
          />
        )}
        {activeProjectName && (
          <GitActionsControl
            gitCwd={gitCwd}
            activeThreadRef={activeThreadRef}
            {...(draftId ? { draftId } : {})}
          />
        )}
        <div className="flex items-center gap-1 rounded-full border border-border/60 bg-popover/80 p-0.5 shadow-sm">
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={pinned ? "Unpin chat" : "Pin chat"}
                  className={cn(
                    "inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                    pinned && "text-primary hover:text-primary",
                  )}
                  onClick={handleTogglePinned}
                />
              }
            >
              <PinIcon className={cn("size-3.5", pinned && "fill-current")} />
            </TooltipTrigger>
            <TooltipPopup side="bottom">{pinned ? "Unpin chat" : "Pin chat"}</TooltipPopup>
          </Tooltip>
          <Menu open={menuOpen} onOpenChange={setMenuOpen}>
            <MenuTrigger
              aria-label={`Open actions for ${activeThreadTitle}`}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-accent data-[popup-open]:text-foreground"
            >
              <EllipsisIcon className="size-3.5" />
            </MenuTrigger>
            <MenuPopup
              align="end"
              side="bottom"
              sideOffset={8}
              className="min-w-40 rounded-2xl shadow-[0_18px_50px_rgba(0,0,0,0.34)] transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0"
            >
              <MenuItem onClick={() => void handleShare()}>
                <Share2Icon className="size-4" />
                Share
              </MenuItem>
              <MenuItem onClick={handleRename}>
                <PencilIcon className="size-4" />
                Rename
              </MenuItem>
              <MenuItem onClick={handleTogglePinned}>
                <PinIcon className="size-4" />
                {pinned ? "Unpin chat" : "Pin Chat"}
              </MenuItem>
              <MenuSeparator />
              <MenuItem variant="destructive" onClick={handleDelete}>
                <Trash2Icon className="size-4" />
                Delete Chat
              </MenuItem>
            </MenuPopup>
          </Menu>
        </div>
      </div>
    </div>
  );
});
