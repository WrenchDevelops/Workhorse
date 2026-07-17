export type DictationInsertTarget = {
  readonly id: string;
  insertText: (text: string) => boolean;
  focus: () => void;
};

const targets = new Map<string, DictationInsertTarget>();
let activeId: string | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function registerDictationTarget(target: DictationInsertTarget): () => void {
  targets.set(target.id, target);
  activeId = target.id;
  notify();
  return () => {
    const wasActive = activeId === target.id;
    targets.delete(target.id);
    if (wasActive) {
      const remaining = [...targets.keys()];
      activeId = remaining[remaining.length - 1] ?? null;
      notify();
    }
  };
}

export function activateDictationTarget(id: string): void {
  if (!targets.has(id) || activeId === id) return;
  activeId = id;
  notify();
}

export function getActiveDictationTarget(): DictationInsertTarget | null {
  if (!activeId) return null;
  return targets.get(activeId) ?? null;
}

export function insertDictationTranscript(text: string): boolean {
  const target = getActiveDictationTarget();
  if (!target) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  const inserted = target.insertText(trimmed);
  if (inserted) {
    target.focus();
  }
  return inserted;
}

export function subscribeDictationTarget(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
