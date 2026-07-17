import { LoaderIcon, MicIcon, SquareIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { cn } from "~/lib/utils";
import {
  getDictationSnapshot,
  startDictation,
  stopDictation,
  subscribeDictation,
} from "./speechDictation";

const BAR_COUNT = 7;

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function DictationHud() {
  const snapshot = useSyncExternalStore(subscribeDictation, getDictationSnapshot, getDictationSnapshot);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (snapshot.phase !== "listening") {
      setElapsed(0);
      return;
    }
    setElapsed(0);
    const id = window.setInterval(() => {
      setElapsed((value) => value + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [snapshot.phase]);

  if (snapshot.phase === "idle" && !snapshot.error) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[80] flex justify-center px-4">
      {snapshot.phase === "listening" ? (
        <div
          className={cn(
            "pointer-events-auto flex h-12 items-center gap-4 rounded-xl border px-5",
            "border-primary/25 bg-card/90 text-foreground shadow-lg backdrop-blur-xl",
            "dark:bg-card/80",
          )}
          role="status"
          aria-live="polite"
        >
          <div className="flex h-5 items-end gap-0.5">
            {Array.from({ length: BAR_COUNT }, (_, index) => (
              <span
                key={index}
                className="w-0.5 origin-bottom rounded-full bg-primary/70 motion-reduce:animate-none"
                style={{
                  height: "100%",
                  animation: `dictation-waveform ${0.6 + index * 0.08}s ease-in-out infinite`,
                  animationDelay: `${index * 0.05}s`,
                }}
              />
            ))}
          </div>
          <span className="min-w-9 text-xs font-medium tabular-nums text-muted-foreground">
            {formatElapsed(elapsed)}
          </span>
          {snapshot.interimTranscript ? (
            <span className="max-w-[40vw] truncate text-xs text-foreground/80">
              {snapshot.interimTranscript}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Listening…</span>
          )}
          <button
            type="button"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg bg-primary/15 text-primary transition-colors hover:bg-primary/25"
            aria-label="Stop dictation"
            onClick={() => stopDictation()}
          >
            <SquareIcon className="size-3 fill-current" />
          </button>
        </div>
      ) : snapshot.phase === "processing" ? (
        <div
          className={cn(
            "pointer-events-auto flex h-12 items-center gap-3 rounded-xl border px-5",
            "border-border/70 bg-card/90 text-foreground shadow-lg backdrop-blur-xl",
          )}
          role="status"
          aria-live="polite"
        >
          <LoaderIcon className="size-3.5 animate-spin text-muted-foreground" />
          <span className="text-xs font-medium text-muted-foreground">Inserting…</span>
        </div>
      ) : snapshot.error ? (
        <div
          className={cn(
            "pointer-events-auto flex h-12 max-w-md items-center gap-3 rounded-xl border px-5",
            "border-destructive/30 bg-card/95 text-foreground shadow-lg backdrop-blur-xl",
          )}
          role="alert"
        >
          <MicIcon className="size-3.5 text-destructive" />
          <span className="text-xs text-destructive">{snapshot.error}</span>
          <button
            type="button"
            className="cursor-pointer text-xs font-medium text-foreground underline-offset-2 hover:underline"
            onClick={() => startDictation()}
          >
            Retry
          </button>
        </div>
      ) : null}
    </div>
  );
}
