import { useSyncExternalStore } from "react";

const STORAGE_KEY = "t3code:code-pinned-thread-keys:v1";

const listeners = new Set<() => void>();

function readPinnedThreadKeys(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

let snapshot = readPinnedThreadKeys();

function persist(next: string[]): void {
  snapshot = [...new Set(next)];
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  }
  for (const listener of listeners) listener();
}

export function getCodePinnedThreadKeysSnapshot(): readonly string[] {
  return snapshot;
}

export function useCodePinnedThreadKeys(): readonly string[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getCodePinnedThreadKeysSnapshot,
    getCodePinnedThreadKeysSnapshot,
  );
}

export function isCodeThreadPinned(threadKey: string): boolean {
  return snapshot.includes(threadKey);
}

export function toggleCodeThreadPinned(threadKey: string): void {
  persist(
    snapshot.includes(threadKey)
      ? snapshot.filter((key) => key !== threadKey)
      : [...snapshot, threadKey],
  );
}

export function removeCodeThreadPin(threadKey: string): void {
  if (!snapshot.includes(threadKey)) return;
  persist(snapshot.filter((key) => key !== threadKey));
}
