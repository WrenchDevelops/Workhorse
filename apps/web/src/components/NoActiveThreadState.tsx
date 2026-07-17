import { SidebarInset } from "./ui/sidebar";
import { WorkspaceAtmosphere } from "./WorkspaceAtmosphere";
import { CodeEditorChatBar } from "./CodeEditorChatBar";
import { isElectron } from "../env";
import { cn } from "~/lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

export function NoActiveThreadState({ embedded = false }: { embedded?: boolean }) {
  const content = (
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden">
        <WorkspaceAtmosphere />
        <header
          className={cn(
            "relative z-10 px-3 transition-[padding-left] duration-200 ease-linear motion-reduce:transition-none sm:px-5",
            isElectron ? "workspace-topbar drag-region" : "workspace-topbar",
            COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
          )}
          aria-hidden={!isElectron}
        >
          {isElectron ? (
            <span className="text-xs text-muted-foreground/50 wco:pr-[var(--workspace-native-controls-inset)]">
              Code
            </span>
          ) : null}
        </header>

        <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-10 pt-4">
          <div className="flex w-full max-w-2xl flex-col items-stretch gap-8">
            <div className="text-center">
              <h1 className="command-center-greeting text-3xl tracking-tight text-foreground sm:text-4xl">
                What do you want to build?
              </h1>
              <p className="mt-3 text-sm text-muted-foreground sm:text-base">
                Choose a project and describe the change.
              </p>
            </div>
            <CodeEditorChatBar className="w-full" />
          </div>
        </div>
      </div>
  );

  if (embedded) {
    return (
      <div className="command-center-surface flex h-full min-h-0 flex-1 overflow-hidden overscroll-y-none bg-background text-foreground">
        {content}
      </div>
    );
  }

  return (
    <SidebarInset className="command-center-surface h-dvh min-h-0 overflow-hidden overscroll-y-none bg-background text-foreground">
      {content}
    </SidebarInset>
  );
}
