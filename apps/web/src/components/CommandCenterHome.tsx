import {
  CalendarDaysIcon,
  CopyIcon,
  FileTextIcon,
  GlobeIcon,
  MicIcon,
  SearchIcon,
  SparklesIcon,
  WalletIcon,
  ArrowUpIcon,
  BotIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toastManager } from "./ui/toast";
import { SidebarInset } from "./ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";
import { WorkspaceAtmosphere } from "./WorkspaceAtmosphere";
import { OpenRouterIcon } from "./Icons";
import ChatMarkdown from "./ChatMarkdown";
import { isElectron } from "../env";
import { registerDictationTarget, activateDictationTarget } from "../dictation/dictationTarget";
import { getDictationSnapshot, subscribeDictation, toggleDictation } from "../dictation/speechDictation";
import {
  saveCommandCenterChat,
  setCommandCenterSelectedModel,
  useCommandCenterChats,
} from "../commandCenterChats";
import {
  workhorseFetch,
  type ChatMessage,
  type MemoryHit,
  type OllamaStatus,
} from "~/lib/workhorseApi";
import { cn } from "~/lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

const QUICK_ACTIONS = [
  { id: "daily-brief", label: "Daily Brief", icon: CalendarDaysIcon, prompt: "Give me my daily brief." },
  {
    id: "missing",
    label: "What am I missing?",
    icon: SparklesIcon,
    prompt: "What am I missing right now?",
  },
  {
    id: "finances",
    label: "Check finances",
    icon: WalletIcon,
    prompt: "Check my finances and summarize anything I should act on.",
  },
  {
    id: "search",
    label: "Search anything",
    icon: SearchIcon,
    prompt: "Search for ",
  },
] as const;

const OPENROUTER_DEEPSEEK_V4_FLASH_MODEL = "deepseek/deepseek-v4-flash";
const OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID = `openrouter:${OPENROUTER_DEEPSEEK_V4_FLASH_MODEL}`;

type CommandCenterModelOption =
  | {
      readonly id: string;
      readonly label: string;
      readonly providerLabel: "Ollama";
      readonly kind: "ollama";
      readonly model: string;
    }
  | {
      readonly id: typeof OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID;
      readonly label: "DeepSeek V4 Flash";
      readonly providerLabel: "OpenRouter";
      readonly kind: "openrouter";
      readonly model: typeof OPENROUTER_DEEPSEEK_V4_FLASH_MODEL;
    };

type ComposerAttachment = {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly text: string;
};

const MAX_ATTACHMENT_BYTES = 256_000;
const TEXT_ATTACHMENT_TYPES = new Set([
  "application/json",
  "application/xml",
  "application/yaml",
  "text/css",
  "text/csv",
  "text/html",
  "text/javascript",
  "text/markdown",
  "text/plain",
  "text/typescript",
  "text/xml",
]);

function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function formatModelLabel(model: string | null | undefined): string {
  if (!model || model.trim().length === 0) return "Model";
  if (model === OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID) return "DeepSeek V4 Flash";
  return model
    .replace(/:latest$/i, "")
    .replace(/^gpt-/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function buildCommandCenterModelOptions(
  ollamaModels: ReadonlyArray<string>,
): CommandCenterModelOption[] {
  return [
    ...ollamaModels.map((model) => ({
      id: model,
      label: model,
      providerLabel: "Ollama" as const,
      kind: "ollama" as const,
      model,
    })),
    {
      id: OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID,
      label: "DeepSeek V4 Flash",
      providerLabel: "OpenRouter",
      kind: "openrouter",
      model: OPENROUTER_DEEPSEEK_V4_FLASH_MODEL,
    },
  ];
}

function normalizeCommandCenterChatError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Chat failed.";
  if (message.includes("/api/workhorse/openrouter/chat") && message.includes("Not Found")) {
    return "OpenRouter support is installed, but the desktop backend has not reloaded the new Workhorse route yet. Quit and relaunch the app, then try DeepSeek V4 Flash again.";
  }
  return message;
}

export function CommandCenterHome({
  initialPrompt = "",
}: {
  initialPrompt?: string;
}) {
  const navigate = useNavigate();
  const [prompt, setPrompt] = useState(initialPrompt);
  const [submitting, setSubmitting] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [dictationPhase, setDictationPhase] = useState(() => getDictationSnapshot().phase);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef(prompt);
  const dictationErrorRef = useRef<string | null>(null);
  const dictationTargetId = useId();
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const chatState = useCommandCenterChats();
  const activeChat = useMemo(
    () => chatState.chats.find((chat) => chat.id === chatState.activeChatId) ?? null,
    [chatState.activeChatId, chatState.chats],
  );
  const modelOptions = useMemo(
    () => buildCommandCenterModelOptions(availableModels),
    [availableModels],
  );
  const selectedModel =
    chatState.selectedModel ?? activeChat?.model ?? modelOptions.at(0)?.id ?? null;
  const selectedModelOption =
    modelOptions.find((option) => option.id === selectedModel) ?? modelOptions.at(0) ?? null;
  const modelLabel = selectedModelOption?.label ?? formatModelLabel(selectedModel);

  promptRef.current = prompt;

  const greeting = useMemo(() => greetingForHour(new Date().getHours()), []);
  const hasConversation = messages.length > 0;

  useEffect(() => {
    setMessages(activeChat?.messages ?? []);
    setPrompt(initialPrompt);
    setAttachments([]);
  }, [activeChat?.id, activeChat?.messages, initialPrompt]);

  useEffect(() => {
    let cancelled = false;
    setModelsLoading(true);
    workhorseFetch<OllamaStatus>("/ollama/status")
      .then((status) => {
        if (cancelled) return;
        const models = status.state === "running" ? status.models : [];
        setAvailableModels(models);
        if (!chatState.selectedModel && !activeChat?.model) {
          setCommandCenterSelectedModel(models[0] ?? OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID);
        }
      })
      .catch(() => {
        if (!cancelled) setAvailableModels([]);
      })
      .finally(() => {
        if (!cancelled) setModelsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeChat?.model, chatState.selectedModel]);

  useEffect(() => {
    if (!modelMenuOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (modelMenuRef.current?.contains(target)) return;
      setModelMenuOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setModelMenuOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modelMenuOpen]);

  useEffect(() => {
    const unsubscribe = subscribeDictation(() => {
      const snapshot = getDictationSnapshot();
      setDictationPhase(snapshot.phase);
      if (snapshot.error && snapshot.error !== dictationErrorRef.current) {
        dictationErrorRef.current = snapshot.error;
        toastManager.add({
          type: "error",
          title: "Dictation failed",
          description: snapshot.error,
        });
      }
      if (!snapshot.error) {
        dictationErrorRef.current = null;
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!hasConversation) return;
    messagesEndRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [hasConversation, messages.length]);

  useEffect(() => {
    return registerDictationTarget({
      id: `command-center:${dictationTargetId}`,
      focus: () => {
        textareaRef.current?.focus();
      },
      insertText: (text) => {
        const current = promptRef.current;
        const needsSpace = current.length > 0 && !/\s$/.test(current);
        setPrompt(`${current}${needsSpace ? " " : ""}${text}`);
        return true;
      },
    });
  }, [dictationTargetId]);

  const readAttachments = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const nextAttachments: ComposerAttachment[] = [];
    for (const file of Array.from(files)) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toastManager.add({
          type: "error",
          title: "Attachment too large",
          description: `${file.name} is larger than 256 KB.`,
        });
        continue;
      }
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      const looksText =
        file.type.startsWith("text/") ||
        TEXT_ATTACHMENT_TYPES.has(file.type) ||
        ["cs", "css", "html", "js", "json", "md", "py", "ts", "tsx", "txt", "xml", "yaml", "yml"].includes(
          extension,
        );
      if (!looksText) {
        toastManager.add({
          type: "error",
          title: "Unsupported attachment",
          description: `${file.name} is not a readable text file yet.`,
        });
        continue;
      }
      nextAttachments.push({
        id: `${file.name}:${file.lastModified}:${file.size}`,
        name: file.name,
        type: file.type || "text/plain",
        size: file.size,
        text: await file.text(),
      });
    }
    if (nextAttachments.length > 0) {
      setAttachments((current) => [...current, ...nextAttachments]);
      textareaRef.current?.focus();
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const startWebPrompt = () => {
    setPrompt((current) => {
      const trimmed = current.trim();
      return trimmed ? `Search the web for: ${trimmed}` : "Search the web for ";
    });
    textareaRef.current?.focus();
  };

  const copyMessage = async (message: ChatMessage) => {
    try {
      await navigator.clipboard?.writeText(message.content);
      toastManager.add({ type: "success", title: "Message copied" });
    } catch {
      toastManager.add({ type: "error", title: "Could not copy message" });
    }
  };

  const submit = async (overrideText?: string) => {
    const text = (overrideText ?? prompt).trim();
    if ((!text && attachments.length === 0) || submitting) return;
    setSubmitting(true);
    document.body.style.cursor = "wait";

    const attachmentContext =
      attachments.length > 0
        ? `\n\nAttached files:\n${attachments
            .map((file) => `--- ${file.name} (${file.type}, ${file.size} bytes) ---\n${file.text}`)
            .join("\n\n")}`
        : "";
    const userContent = `${text || "Review the attached file."}${attachmentContext}`;
    const userMessage: ChatMessage = { role: "user", content: userContent };
    const nextMessages = [...messages, userMessage];
    const activeChatId = activeChat?.id ?? chatState.activeChatId;
    const selectedModelForRequest = selectedModel;
    const selectedOptionForRequest = selectedModelOption;
    setMessages(nextMessages);
    const savedUserChat = saveCommandCenterChat({
      chatId: activeChatId,
      messages: nextMessages,
      model: selectedModelForRequest,
    });
    setPrompt("");
    setAttachments([]);

    try {
      let resolvedModel = selectedModelForRequest;
      let requestKind: CommandCenterModelOption["kind"] = selectedOptionForRequest?.kind ?? "ollama";
      if (requestKind === "ollama") {
        const status = await workhorseFetch<OllamaStatus>("/ollama/status");
        if (status.state !== "running") {
          const failedMessages: ChatMessage[] = [
            ...nextMessages,
            {
              role: "assistant",
              content: "Ollama is not running. Start or install Ollama in Settings -> Integrations.",
            },
          ];
          toastManager.add({
            type: "error",
            title: "Ollama is not running",
            description: "Start or install Ollama in Settings -> Integrations.",
          });
          setMessages(failedMessages);
          saveCommandCenterChat({
            chatId: savedUserChat.id,
            messages: failedMessages,
            model: selectedModelForRequest,
          });
          return;
        }
        resolvedModel =
          selectedModelForRequest && status.models.includes(selectedModelForRequest)
            ? selectedModelForRequest
            : status.models.at(0) ?? OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID;
        if (resolvedModel === OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID) {
          requestKind = "openrouter";
        } else if (resolvedModel && resolvedModel !== selectedModelForRequest) {
          setCommandCenterSelectedModel(resolvedModel);
        }
      }
      if (requestKind === "openrouter") {
        resolvedModel = OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID;
      }

      if (!resolvedModel) {
        const failedMessages: ChatMessage[] = [
          ...nextMessages,
          {
            role: "assistant",
            content: "No chat model is available.",
          },
        ];
        toastManager.add({
          type: "error",
          title: "No chat model",
          description: "Select a model before sending.",
        });
        setMessages(failedMessages);
        saveCommandCenterChat({
          chatId: savedUserChat.id,
          messages: failedMessages,
          model: selectedModelForRequest,
        });
        return;
      }

      let systemExtra = "";
      try {
        const hits = await workhorseFetch<MemoryHit[]>("/memory/search", {
          method: "POST",
          body: JSON.stringify({ text, limit: 5 }),
        });
        if (hits.length > 0) {
          systemExtra = hits
            .map((hit) => `- ${hit.title}: ${hit.body.slice(0, 240)}`)
            .join("\n");
        }
      } catch {
        // Memory is optional when Ollama embeddings are unavailable.
      }

      const payload: ChatMessage[] = [
        {
          role: "system",
          content: systemExtra
            ? `You are Workhorse, a private local assistant. Relevant memory:\n${systemExtra}`
            : requestKind === "openrouter"
              ? "You are Workhorse, a helpful assistant powered by OpenRouter."
              : "You are Workhorse, a private local assistant powered by Ollama.",
        },
        ...nextMessages,
      ];

      const result =
        requestKind === "openrouter"
          ? await workhorseFetch<{ ok: true; content: string } | { ok: false; error: string }>(
              "/openrouter/chat",
              {
                method: "POST",
                body: JSON.stringify({
                  messages: payload,
                  model: OPENROUTER_DEEPSEEK_V4_FLASH_MODEL,
                }),
              },
            )
          : await workhorseFetch<{ ok: true; content: string } | { ok: false; error: string }>(
              "/ollama/chat",
              {
                method: "POST",
                body: JSON.stringify({
                  messages: payload,
                  model: resolvedModel,
                }),
              },
            );

      if (!result.ok) {
        throw new Error(result.error);
      }

      const completedMessages: ChatMessage[] = [
        ...nextMessages,
        { role: "assistant", content: result.content },
      ];
      setMessages(completedMessages);
      const completedChat = saveCommandCenterChat({
        chatId: savedUserChat.id,
        messages: completedMessages,
        model: resolvedModel,
      });
      void workhorseFetch("/memory/upsert", {
        method: "POST",
        body: JSON.stringify({
          id: `command-center-chat:${completedChat.id}`,
          type: "chat",
          title: completedChat.title,
          body: completedMessages
            .map((message) => `${message.role.toUpperCase()}: ${message.content}`)
            .join("\n\n"),
          updatedAt: Date.now(),
        }),
      }).catch(() => {
        // Searchable memory is best-effort; local chat saving already succeeded.
      });
    } catch (error) {
      const errorMessage = normalizeCommandCenterChatError(error);
      const failedMessages: ChatMessage[] = [
        ...nextMessages,
        {
          role: "assistant",
          content: `Chat failed: ${errorMessage}`,
        },
      ];
      toastManager.add({
        type: "error",
        title: "Chat failed",
        description: errorMessage,
      });
      setMessages(failedMessages);
      saveCommandCenterChat({
        chatId: savedUserChat.id,
        messages: failedMessages,
        model: selectedModelForRequest,
      });
    } finally {
      setSubmitting(false);
      document.body.style.cursor = "";
    }
  };

  return (
    <SidebarInset className="command-center-surface h-dvh min-h-0 overflow-hidden overscroll-y-none bg-background text-foreground">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <WorkspaceAtmosphere />

        <header
          className={cn(
            "relative z-10 px-4 transition-[padding-left] duration-200 ease-linear motion-reduce:transition-none sm:px-6",
            isElectron ? "workspace-topbar drag-region" : "workspace-topbar",
            COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
          )}
          aria-hidden
        />

          <div
            ref={scrollAreaRef}
            className={cn(
              "relative z-10 flex min-h-0 flex-1 flex-col px-6",
              hasConversation
                ? "items-center overflow-hidden pb-6 pt-4"
                : "items-center justify-center overflow-y-auto pb-16 pt-4",
            )}
          >
            <div
              className={cn(
                "flex w-full max-w-2xl flex-col items-center self-center",
                hasConversation && "h-full min-h-0 justify-between",
            )}
          >
            {!hasConversation && (
              <>
                <h1 className="command-center-greeting text-center text-4xl tracking-tight text-foreground sm:text-5xl">
                  {greeting}
                </h1>
                <p className="mt-3 text-center text-sm text-muted-foreground sm:text-base">
                  How can I help you today?
                </p>
                <p className="mt-2 text-center text-xs text-muted-foreground/70">
                  Chat via Ollama or OpenRouter.{" "}
                  <Link to="/settings/integrations" className="underline-offset-2 hover:underline">
                    Integrations
                  </Link>
                </p>

                <div className="mt-8 flex w-full flex-wrap items-center justify-center gap-2">
                  {QUICK_ACTIONS.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border/70 bg-card/70 px-3.5 py-2 text-sm text-foreground/90 shadow-xs transition-colors hover:bg-accent dark:bg-card/40 dark:shadow-none"
                      onClick={() => {
                        if (action.prompt.endsWith(" ")) {
                          setPrompt(action.prompt);
                          textareaRef.current?.focus();
                          return;
                        }
                        void submit(action.prompt);
                      }}
                    >
                      <action.icon className="size-3.5 text-muted-foreground" />
                      {action.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            {hasConversation && (
              <div className="mb-4 flex min-h-0 w-full flex-1 flex-col gap-3 overflow-y-auto pr-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {messages.map((message, index) => (
                  <MessageBubble
                    key={`${message.role}-${index}`}
                    message={message}
                    onCopy={() => void copyMessage(message)}
                  />
                ))}
                {submitting && <AssistantThinkingBubble model={selectedModel} />}
                <div ref={messagesEndRef} aria-hidden />
              </div>
            )}

            <div className="relative mt-2 w-full shrink-0 rounded-[22px] border border-border/70 bg-card/95 p-3 shadow-[0_16px_48px_rgba(0,0,0,0.18)] backdrop-blur-md dark:bg-card/55 dark:shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="sr-only"
                accept=".cs,.css,.csv,.html,.js,.json,.md,.py,.ts,.tsx,.txt,.xml,.yaml,.yml,text/*,application/json"
                onChange={(event) => void readAttachments(event.currentTarget.files)}
              />
              {attachments.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2 px-1">
                  {attachments.map((file) => (
                    <span
                      key={file.id}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/70 bg-muted/30 px-2.5 py-1 text-xs text-foreground"
                    >
                      <FileTextIcon className="size-3 text-muted-foreground" />
                      <span className="max-w-44 truncate">{file.name}</span>
                      <button
                        type="button"
                        className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                        aria-label={`Remove ${file.name}`}
                        onClick={() =>
                          setAttachments((current) =>
                            current.filter((attachment) => attachment.id !== file.id),
                          )
                        }
                      >
                        <XIcon className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <textarea
                ref={textareaRef}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onFocus={() => {
                  activateDictationTarget(`command-center:${dictationTargetId}`);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void submit();
                  }
                }}
                rows={2}
                placeholder="Do anything"
                className="min-h-14 w-full resize-none bg-transparent px-2 py-1.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/70"
              />
              <div className="mt-1 flex items-center justify-between gap-2 px-1">
                <div className="flex min-w-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label="Add file"
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <PlusIcon className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-primary/35 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
                    aria-label="Full access"
                    onClick={() => void navigate({ to: "/work" })}
                  >
                    <CircleAlertIcon className="size-3.5" />
                    <span>Full access</span>
                  </button>
                  <IconChip label="Web search prompt" onClick={startWebPrompt}>
                    <GlobeIcon className="size-3.5" />
                  </IconChip>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <div ref={modelMenuRef} className="relative">
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label="Model"
                      aria-expanded={modelMenuOpen}
                      aria-haspopup="listbox"
                      disabled={modelOptions.length === 0}
                      title={selectedModelOption?.label ?? (modelsLoading ? "Loading models" : "No models")}
                      onClick={() => setModelMenuOpen((open) => !open)}
                    >
                      <span className="max-w-[9rem] truncate">
                        {modelsLoading ? "Model" : modelLabel}
                      </span>
                      <ChevronDownIcon
                        className={cn(
                          "size-3 opacity-70 transition-transform",
                          modelMenuOpen && "rotate-180",
                        )}
                      />
                    </button>
                    {modelMenuOpen ? (
                      <div
                        role="listbox"
                        className="absolute bottom-full right-0 z-40 mb-2 min-w-56 overflow-hidden rounded-2xl border border-border/70 bg-popover p-1.5 text-popover-foreground shadow-[0_16px_40px_rgba(0,0,0,0.24),inset_0_1px_0_color-mix(in_oklab,var(--foreground)_7%,transparent)] dark:bg-popover dark:shadow-[0_20px_50px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.055)]"
                      >
                        <div className="px-2.5 pb-1.5 pt-1 text-[11px] font-medium text-muted-foreground">
                          Local Ollama models
                        </div>
                        {availableModels.map((model) => {
                          const selected = model === selectedModel;
                          return (
                            <button
                              key={model}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={cn(
                                "flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent/80",
                                selected && "bg-accent/60 text-foreground",
                              )}
                              onClick={() => {
                                setCommandCenterSelectedModel(model);
                                setModelMenuOpen(false);
                                textareaRef.current?.focus();
                              }}
                            >
                              <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
                              <span className="min-w-0 flex-1 truncate">{model}</span>
                            </button>
                          );
                        })}
                        <div className="my-1 border-t border-border/60" />
                        <div className="px-2.5 pb-1.5 pt-1 text-[11px] font-medium text-muted-foreground">
                          OpenRouter
                        </div>
                        <button
                          type="button"
                          role="option"
                          aria-selected={selectedModel === OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID}
                          className={cn(
                            "flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent/80",
                            selectedModel === OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID &&
                              "bg-accent/60 text-foreground",
                          )}
                          onClick={() => {
                            setCommandCenterSelectedModel(OPENROUTER_DEEPSEEK_V4_FLASH_OPTION_ID);
                            setModelMenuOpen(false);
                            textareaRef.current?.focus();
                          }}
                        >
                          <OpenRouterIcon className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate">DeepSeek V4 Flash</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <IconChip
                    label={dictationPhase === "listening" ? "Stop dictation" : "Voice dictation"}
                    active={dictationPhase === "listening"}
                    onClick={() => {
                      activateDictationTarget(`command-center:${dictationTargetId}`);
                      toggleDictation();
                    }}
                  >
                    <MicIcon className="size-3.5" />
                  </IconChip>
                  <button
                    type="button"
                    className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full bg-foreground/10 text-foreground transition-colors hover:bg-foreground/15 disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={(!prompt.trim() && attachments.length === 0) || submitting}
                    onClick={() => void submit()}
                    aria-label="Send"
                  >
                    {submitting ? (
                      <LoaderCircleIcon className="size-4 animate-spin" />
                    ) : (
                      <ArrowUpIcon className="size-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}

function MessageBubble({
  message,
  onCopy,
}: {
  message: ChatMessage;
  onCopy: () => void;
}) {
  const isUser = message.role === "user";
  return (
    <div className={cn("group/message flex max-w-[92%] flex-col", isUser ? "self-end" : "self-start")}>
      <div
        className={cn(
          "min-w-0 overflow-hidden rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-xs transition-all duration-300 ease-out animate-in fade-in-0 slide-in-from-bottom-1",
          isUser
            ? "bg-primary/15 text-foreground"
            : "border border-border/60 bg-card/50 text-foreground",
        )}
      >
        <ChatMarkdown
          text={message.content}
          cwd={undefined}
          lineBreaks
          className={cn(isUser ? "text-foreground/90" : "text-foreground/85")}
        />
      </div>
      <button
        type="button"
        aria-label="Copy message"
        className={cn(
          "mt-1 inline-flex h-7 w-fit cursor-pointer items-center gap-1.5 rounded-full px-2 text-[11px] font-medium text-muted-foreground opacity-0 outline-none transition-[opacity,background-color,color] duration-150 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover/message:opacity-100",
          isUser ? "self-end" : "self-start",
        )}
        onClick={onCopy}
      >
        <CopyIcon className="size-3.5" />
        Copy
      </button>
    </div>
  );
}

function AssistantThinkingBubble({ model }: { model: string | null }) {
  return (
    <div className="flex max-w-[92%] items-center gap-3 self-start rounded-2xl border border-border/60 bg-card/50 px-4 py-3 text-sm text-foreground shadow-xs animate-in fade-in-0 slide-in-from-bottom-1">
      <BotIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate text-muted-foreground">
        {model ? `${model} is thinking` : "Thinking"}
      </span>
      <span className="inline-flex items-center gap-1" aria-hidden>
        <span className="size-1.5 animate-bounce rounded-full bg-primary/70 [animation-delay:-160ms]" />
        <span className="size-1.5 animate-bounce rounded-full bg-primary/70 [animation-delay:-80ms]" />
        <span className="size-1.5 animate-bounce rounded-full bg-primary/70" />
      </span>
    </div>
  );
}

function IconChip({
  children,
  label,
  active = false,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={onClick ? active : undefined}
      onClick={onClick}
      className={cn(
        "inline-flex size-8 cursor-pointer items-center justify-center rounded-full transition-colors",
        active
          ? "bg-primary/15 text-primary"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
