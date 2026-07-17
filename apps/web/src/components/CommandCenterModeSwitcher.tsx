import { useNavigate, useRouter } from "@tanstack/react-router";
import { cn } from "~/lib/utils";
import { resolveCodeLandingPath, type CommandCenterMode } from "~/commandCenterMode";

const MODES: ReadonlyArray<{ id: CommandCenterMode; label: string }> = [
  { id: "chat", label: "Chat" },
  { id: "work", label: "Work" },
  { id: "code", label: "Code" },
];

export function CommandCenterModeSwitcher({
  activeMode,
  className,
}: {
  activeMode: CommandCenterMode;
  className?: string;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const activeIndex = Math.max(
    0,
    MODES.findIndex((mode) => mode.id === activeMode),
  );

  return (
    <div
      className={cn(
        "relative grid grid-cols-3 rounded-xl bg-black/[0.04] p-1 ring-1 ring-inset ring-border dark:bg-black/25 dark:ring-white/[0.06]",
        className,
      )}
      role="tablist"
      aria-label="Command Center modes"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-lg bg-card shadow-sm ring-1 ring-border/60 transition-transform duration-400 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none dark:bg-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] dark:ring-0"
        style={{ transform: `translateX(${activeIndex * 100}%)` }}
      />
      {MODES.map((mode) => {
        const selected = activeMode === mode.id;
        return (
          <button
            key={mode.id}
            type="button"
            role="tab"
            aria-selected={selected}
            className={cn(
              "relative z-10 cursor-pointer rounded-lg px-2 py-1.5 text-center text-[12px] font-medium tracking-tight transition-colors duration-300 ease-out motion-reduce:transition-none",
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground/80",
            )}
            onClick={() => {
              if (mode.id === "chat") {
                void navigate({ to: "/" });
                return;
              }
              if (mode.id === "work") {
                void navigate({ to: "/work" });
                return;
              }
              void router.navigate({ to: resolveCodeLandingPath() });
            }}
          >
            {mode.label}
          </button>
        );
      })}
    </div>
  );
}
