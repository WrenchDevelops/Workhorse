import { useSyncExternalStore } from "react";

import type { ChatMessage } from "~/lib/workhorseApi";

const STORAGE_KEY = "t3code:command-center-chats:v1";

export type CommandCenterChat = {
  readonly id: string;
  readonly title: string;
  readonly messages: ChatMessage[];
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly model: string | null;
};

export type CommandCenterChatState = {
  readonly chats: CommandCenterChat[];
  readonly activeChatId: string | null;
  readonly selectedModel: string | null;
  readonly pinnedChatIds: string[];
  readonly archivedChatIds: string[];
};

const emptyState: CommandCenterChatState = {
  chats: [],
  activeChatId: null,
  selectedModel: null,
  pinnedChatIds: [],
  archivedChatIds: [],
};

const listeners = new Set<() => void>();
let idCounter = 0;

function isBrowserStorageAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function parseStoredState(value: string | null): CommandCenterChatState {
  if (!value) return emptyState;
  try {
    const parsed = JSON.parse(value) as Partial<CommandCenterChatState>;
    const chats = Array.isArray(parsed.chats)
      ? parsed.chats
          .filter((chat): chat is CommandCenterChat => {
            return (
              typeof chat === "object" &&
              chat !== null &&
              typeof chat.id === "string" &&
              typeof chat.title === "string" &&
              Array.isArray(chat.messages) &&
              typeof chat.createdAt === "number" &&
              typeof chat.updatedAt === "number"
            );
          })
          .map((chat) => ({
            ...chat,
            model: typeof chat.model === "string" ? chat.model : null,
          }))
      : [];
    const chatIds = new Set(chats.map((chat) => chat.id));
    const pinnedChatIds = Array.isArray(parsed.pinnedChatIds)
      ? parsed.pinnedChatIds.filter((id): id is string => typeof id === "string" && chatIds.has(id))
      : [];
    const archivedChatIds = Array.isArray(parsed.archivedChatIds)
      ? parsed.archivedChatIds.filter(
          (id): id is string => typeof id === "string" && chatIds.has(id),
        )
      : [];
    const activeChatId =
      typeof parsed.activeChatId === "string" &&
      chatIds.has(parsed.activeChatId) &&
      !archivedChatIds.includes(parsed.activeChatId)
        ? parsed.activeChatId
        : null;
    return {
      chats: chats.sort((a, b) => b.updatedAt - a.updatedAt),
      activeChatId,
      selectedModel: typeof parsed.selectedModel === "string" ? parsed.selectedModel : null,
      pinnedChatIds,
      archivedChatIds,
    };
  } catch {
    return emptyState;
  }
}

let snapshot: CommandCenterChatState = isBrowserStorageAvailable()
  ? parseStoredState(window.localStorage.getItem(STORAGE_KEY))
  : emptyState;

function persist(next: CommandCenterChatState): void {
  snapshot = {
    ...next,
    chats: [...next.chats].sort((a, b) => b.updatedAt - a.updatedAt),
  };
  if (isBrowserStorageAvailable()) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  }
  for (const listener of listeners) listener();
}

function createId(): string {
  idCounter += 1;
  return `chat-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function deriveChatTitle(messages: ReadonlyArray<ChatMessage>): string {
  const firstUserMessage = messages.find((message) => message.role === "user")?.content.trim();
  if (!firstUserMessage) return "New chat";
  const singleLine = firstUserMessage.replace(/\s+/g, " ");
  return singleLine.length > 42 ? `${singleLine.slice(0, 39)}...` : singleLine;
}

export function getCommandCenterChatsSnapshot(): CommandCenterChatState {
  return snapshot;
}

export function subscribeCommandCenterChats(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCommandCenterChats(): CommandCenterChatState {
  return useSyncExternalStore(
    subscribeCommandCenterChats,
    getCommandCenterChatsSnapshot,
    getCommandCenterChatsSnapshot,
  );
}

export function startNewCommandCenterChat(): void {
  persist({
    ...snapshot,
    activeChatId: null,
  });
}

export function setActiveCommandCenterChatId(chatId: string | null): void {
  persist({
    ...snapshot,
    activeChatId: chatId && snapshot.chats.some((chat) => chat.id === chatId) ? chatId : null,
  });
}

export function setCommandCenterSelectedModel(model: string | null): void {
  persist({
    ...snapshot,
    selectedModel: model,
  });
}

export function toggleCommandCenterChatPinned(chatId: string): void {
  const exists = snapshot.chats.some((chat) => chat.id === chatId);
  if (!exists) return;
  const pinned = snapshot.pinnedChatIds.includes(chatId);
  persist({
    ...snapshot,
    pinnedChatIds: pinned
      ? snapshot.pinnedChatIds.filter((id) => id !== chatId)
      : [...snapshot.pinnedChatIds, chatId],
    archivedChatIds: snapshot.archivedChatIds.filter((id) => id !== chatId),
  });
}

export function archiveCommandCenterChat(chatId: string): void {
  const exists = snapshot.chats.some((chat) => chat.id === chatId);
  if (!exists || snapshot.archivedChatIds.includes(chatId)) return;
  persist({
    ...snapshot,
    activeChatId: snapshot.activeChatId === chatId ? null : snapshot.activeChatId,
    pinnedChatIds: snapshot.pinnedChatIds.filter((id) => id !== chatId),
    archivedChatIds: [...snapshot.archivedChatIds, chatId],
  });
}

export function restoreCommandCenterChat(chatId: string): void {
  const exists = snapshot.chats.some((chat) => chat.id === chatId);
  if (!exists) return;
  persist({
    ...snapshot,
    archivedChatIds: snapshot.archivedChatIds.filter((id) => id !== chatId),
  });
}

export function renameCommandCenterChat(chatId: string, title: string): void {
  const trimmed = title.trim();
  if (!trimmed) return;
  const exists = snapshot.chats.some((chat) => chat.id === chatId);
  if (!exists) return;
  persist({
    ...snapshot,
    chats: snapshot.chats.map((chat) =>
      chat.id === chatId ? { ...chat, title: trimmed, updatedAt: Date.now() } : chat,
    ),
  });
}

export function duplicateCommandCenterChat(chatId: string): CommandCenterChat | null {
  const source = snapshot.chats.find((chat) => chat.id === chatId);
  if (!source) return null;
  const now = Date.now();
  const duplicate: CommandCenterChat = {
    ...source,
    id: createId(),
    title: `${source.title} copy`,
    createdAt: now,
    updatedAt: now,
  };
  persist({
    ...snapshot,
    activeChatId: duplicate.id,
    chats: [duplicate, ...snapshot.chats],
  });
  return duplicate;
}

export function deleteCommandCenterChat(chatId: string): void {
  const exists = snapshot.chats.some((chat) => chat.id === chatId);
  if (!exists) return;
  persist({
    ...snapshot,
    activeChatId: snapshot.activeChatId === chatId ? null : snapshot.activeChatId,
    pinnedChatIds: snapshot.pinnedChatIds.filter((id) => id !== chatId),
    archivedChatIds: snapshot.archivedChatIds.filter((id) => id !== chatId),
    chats: snapshot.chats.filter((chat) => chat.id !== chatId),
  });
}

export function saveCommandCenterChat(input: {
  readonly chatId: string | null;
  readonly messages: ChatMessage[];
  readonly model: string | null;
}): CommandCenterChat {
  const now = Date.now();
  const existing = input.chatId
    ? snapshot.chats.find((chat) => chat.id === input.chatId)
    : undefined;
  const chat: CommandCenterChat = {
    id: existing?.id ?? createId(),
    title: deriveChatTitle(input.messages),
    messages: input.messages,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    model: input.model,
  };
  persist({
    ...snapshot,
    activeChatId: chat.id,
    archivedChatIds: snapshot.archivedChatIds.filter((id) => id !== chat.id),
    chats: [chat, ...snapshot.chats.filter((current) => current.id !== chat.id)],
  });
  return chat;
}
