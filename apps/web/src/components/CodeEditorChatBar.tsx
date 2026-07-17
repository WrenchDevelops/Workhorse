import {
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  FolderIcon,
  GitBranchIcon,
  HandIcon,
  LaptopIcon,
  MicIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  ShieldCheckIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import {
  DEFAULT_MODEL,
  DEFAULT_RUNTIME_MODE,
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderOptionDescriptor,
  type ModelSelection,
  type EnvironmentId,
  type RuntimeMode,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import {
  buildProviderOptionSelectionsFromDescriptors,
  getProviderOptionCurrentLabel,
  getProviderOptionCurrentValue,
  getProviderOptionDescriptors,
} from "@t3tools/shared/model";
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopedProjectKey } from "@t3tools/client-runtime/environment";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { activateDictationTarget, registerDictationTarget } from "../dictation/dictationTarget";
import {
  getDictationSnapshot,
  subscribeDictation,
  toggleDictation,
} from "../dictation/speechDictation";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useClientSettings, usePrimarySettings } from "../hooks/useSettings";
import { ensureLocalApi, readLocalApi } from "../localApi";
import { inferProjectTitleFromPath } from "../lib/projectPaths";
import {
  deriveLogicalProjectKeyFromSettings,
  getProjectOrderKey,
  selectProjectGroupingSettings,
} from "../logicalProject";
import { orderItemsByPreferredIds } from "./Sidebar.logic";
import { projectEnvironment } from "../state/projects";
import { primaryServerProvidersAtom } from "../state/server";
import { useProjects } from "../state/entities";
import { usePrimaryEnvironment } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { useAtomCommand } from "../state/use-atom-command";
import { vcsEnvironment } from "../state/vcs";
import { useComposerDraftStore } from "../composerDraftStore";
import { legacyProjectCwdPreferenceKey, useUiStateStore } from "../uiStateStore";
import { cn, newProjectId } from "~/lib/utils";
import { ProjectFavicon } from "./ProjectFavicon";
import { getTriggerDisplayModelLabel, type ModelEsque } from "./chat/providerIconUtils";
import {
  getCustomModelOptionsByInstance,
  resolveAppModelSelectionState,
} from "../modelSelection";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  sortProviderInstanceEntries,
  type ProviderInstanceEntry,
} from "../providerInstances";
import { Button } from "./ui/button";
import { ProviderInstanceIcon } from "./chat/ProviderInstanceIcon";
import { OpenRouterIcon } from "./Icons";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";
import { stackedThreadToast, toastManager } from "./ui/toast";

const RUNTIME_MODE_OPTIONS: ReadonlyArray<{
  readonly mode: RuntimeMode;
  readonly label: string;
  readonly description: string;
  readonly icon: LucideIcon;
}> = [
  {
    mode: "approval-required",
    label: "Ask first",
    description: "Check with you before edits and commands.",
    icon: HandIcon,
  },
  {
    mode: "auto-accept-edits",
    label: "Auto-approve edits",
    description: "Edit freely, ask before riskier stuff.",
    icon: ShieldCheckIcon,
  },
  {
    mode: "full-access",
    label: "Full access",
    description: "Go ahead with files, commands, and the web.",
    icon: CircleAlertIcon,
  },
];

const RUNTIME_MODE_BY_ID = Object.fromEntries(
  RUNTIME_MODE_OPTIONS.map((option) => [option.mode, option]),
) as Record<RuntimeMode, (typeof RUNTIME_MODE_OPTIONS)[number]>;

type PickerView = "projects" | "new-project";

type CodeModelQuickPickerSubmenu = "provider" | "model" | string | null;

function updateDescriptorValue(
  descriptors: ReadonlyArray<ProviderOptionDescriptor>,
  id: string,
  value: string,
): ReadonlyArray<ProviderOptionDescriptor> {
  return descriptors.map((descriptor) =>
    descriptor.id === id && descriptor.type === "select"
      ? { ...descriptor, currentValue: value }
      : descriptor,
  );
}

function isOpenRouterLikeProviderEntry(entry: ProviderInstanceEntry): boolean {
  const haystack = `${entry.instanceId} ${entry.displayName} ${entry.driverKind}`.toLowerCase();
  return haystack.includes("openrouter") || haystack.includes("open router");
}

function ProviderQuickPickerIcon(props: { entry: ProviderInstanceEntry; className?: string }) {
  if (isOpenRouterLikeProviderEntry(props.entry)) {
    return <OpenRouterIcon className={cn("shrink-0 text-muted-foreground", props.className)} />;
  }
  return (
    <ProviderInstanceIcon
      driverKind={props.entry.driverKind}
      displayName={props.entry.displayName}
      {...(props.entry.accentColor ? { accentColor: props.entry.accentColor } : {})}
      {...(props.className ? { className: props.className, iconClassName: props.className } : {})}
      badgeContent="none"
    />
  );
}

export function CodeModelQuickPicker(props: {
  open: boolean;
  activeSelection: ModelSelection;
  fallbackSelection: ModelSelection;
  providerInstanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>;
  descriptors: ReadonlyArray<ProviderOptionDescriptor>;
  onOpenChange: (open: boolean) => void;
  onSelectionChange: (selection: ModelSelection) => void;
}) {
  const [activeSubmenu, setActiveSubmenu] = useState<CodeModelQuickPickerSubmenu>(null);
  const activeEntry =
    props.providerInstanceEntries.find(
      (entry) => entry.instanceId === props.activeSelection.instanceId,
    ) ?? null;
  const activeModels = props.modelOptionsByInstance.get(props.activeSelection.instanceId) ?? [];
  const activeModel =
    activeModels.find((model) => model.slug === props.activeSelection.model) ?? activeModels[0];
  const hasRealOpenRouterProvider = props.providerInstanceEntries.some(
    (entry) => entry.driverKind === ProviderDriverKind.make("openrouter"),
  );
  const selectableProviderEntries = props.providerInstanceEntries.filter((entry) => {
    if ((props.modelOptionsByInstance.get(entry.instanceId)?.length ?? 0) === 0) return false;
    return !(
      hasRealOpenRouterProvider &&
      entry.driverKind !== ProviderDriverKind.make("openrouter") &&
      isOpenRouterLikeProviderEntry(entry)
    );
  });
  const selectableDescriptors = props.descriptors.filter(
    (descriptor): descriptor is Extract<ProviderOptionDescriptor, { type: "select" }> =>
      descriptor.type === "select" && descriptor.options.length > 0,
  );
  const activeSelectDescriptor =
    activeSubmenu && activeSubmenu !== "provider" && activeSubmenu !== "model"
      ? selectableDescriptors.find((descriptor) => descriptor.id === activeSubmenu)
      : null;
  const modelLabel = activeModel
    ? getTriggerDisplayModelLabel(activeModel)
    : props.activeSelection.model;
  const triggerLabel = [
    modelLabel,
    selectableDescriptors[0] ? getProviderOptionCurrentLabel(selectableDescriptors[0]) : null,
  ]
    .filter(Boolean)
    .join(" ");

  const close = () => {
    setActiveSubmenu(null);
    props.onOpenChange(false);
  };
  const selectModel = (selection: ModelSelection, model: ModelEsque) => {
    const serverModel =
      props.providerInstanceEntries
        .find((entry) => entry.instanceId === selection.instanceId)
        ?.models.find((candidate) => candidate.slug === model.slug) ?? null;
    const descriptors = serverModel
      ? getProviderOptionDescriptors({
          caps: serverModel.capabilities ?? { optionDescriptors: [] },
        })
      : [];
    props.onSelectionChange({
      ...selection,
      model: model.slug,
      options: buildProviderOptionSelectionsFromDescriptors(descriptors) ?? [],
    });
  };

  return (
    <div className="relative self-end">
      <button
        type="button"
        className="inline-flex h-8 min-w-42 cursor-pointer items-center justify-center gap-2 rounded-full border border-border/70 bg-card px-3 text-xs font-medium text-foreground/85 shadow-[0_8px_18px_rgba(0,0,0,0.08),inset_0_1px_0_color-mix(in_oklab,var(--foreground)_8%,transparent)] transition-colors hover:bg-accent dark:bg-card/95 dark:shadow-[0_10px_24px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.06)]"
        aria-haspopup="menu"
        aria-expanded={props.open}
        onClick={() => props.onOpenChange(!props.open)}
      >
        {activeEntry ? <ProviderQuickPickerIcon entry={activeEntry} className="size-3.5" /> : null}
        {activeEntry ? <span className="h-3.5 w-px shrink-0 bg-border/70" aria-hidden /> : null}
        <span className="min-w-0 truncate">{triggerLabel || "Model"}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 opacity-70" />
      </button>

      {props.open ? (
        <div
          role="menu"
          className="absolute bottom-full right-0 z-50 mb-2 w-56 rounded-xl border border-border/70 bg-popover p-1.5 text-popover-foreground shadow-[0_18px_48px_rgba(0,0,0,0.32),inset_0_1px_0_color-mix(in_oklab,var(--foreground)_7%,transparent)] ring-1 ring-black/5 dark:shadow-[0_20px_58px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.055)]"
        >
          <button
            type="button"
            role="menuitem"
            className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors hover:bg-muted/80 data-[active=true]:bg-muted"
            data-active={activeSubmenu === "provider"}
            onMouseEnter={() => setActiveSubmenu("provider")}
            onClick={() => setActiveSubmenu((value) => (value === "provider" ? null : "provider"))}
          >
            <span className="flex-1 text-foreground/85">Provider</span>
            <span className="max-w-24 truncate text-muted-foreground">
              {activeEntry?.displayName ?? "Auto"}
            </span>
            <ChevronRightIcon className="size-3.5 text-muted-foreground" />
          </button>

          <button
            type="button"
            role="menuitem"
            className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors hover:bg-muted/80 data-[active=true]:bg-muted"
            data-active={activeSubmenu === "model"}
            onMouseEnter={() => setActiveSubmenu("model")}
            onClick={() => setActiveSubmenu((value) => (value === "model" ? null : "model"))}
          >
            <span className="flex-1 text-foreground/85">Model</span>
            <span className="max-w-24 truncate text-muted-foreground">
              {activeModel ? getTriggerDisplayModelLabel(activeModel) : props.activeSelection.model}
            </span>
            <ChevronRightIcon className="size-3.5 text-muted-foreground" />
          </button>

          {selectableDescriptors.map((descriptor) => (
            <button
              key={descriptor.id}
              type="button"
              role="menuitem"
              className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors hover:bg-muted/80 data-[active=true]:bg-muted"
              data-active={activeSubmenu === descriptor.id}
              onMouseEnter={() => setActiveSubmenu(descriptor.id)}
              onClick={() =>
                setActiveSubmenu((value) => (value === descriptor.id ? null : descriptor.id))
              }
            >
              <span className="flex-1 text-foreground/85">{descriptor.label}</span>
              <span className="max-w-24 truncate text-muted-foreground">
                {getProviderOptionCurrentLabel(descriptor) ?? ""}
              </span>
              <ChevronRightIcon className="size-3.5 text-muted-foreground" />
            </button>
          ))}

          <div className="my-1 border-t border-border/55" />
          <button
            type="button"
            role="menuitem"
            className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            onClick={() => {
              props.onSelectionChange(props.fallbackSelection);
              close();
            }}
          >
            <span className="flex-1">Reset to default</span>
            <RotateCcwIcon className="size-3.5" />
          </button>

          {activeSubmenu === "model" ? (
            <div className="absolute bottom-0 left-[calc(100%+0.375rem)] max-h-72 w-64 overflow-y-auto rounded-xl border border-border/70 bg-popover p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.32),inset_0_1px_0_color-mix(in_oklab,var(--foreground)_7%,transparent)] dark:shadow-[0_20px_58px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.055)]">
              <div className="px-2 pb-1.5 pt-1 text-[11px] font-medium text-muted-foreground">
                {activeEntry?.displayName ?? "Model"}
              </div>
              {activeModels.map((model) => {
                const selected = model.slug === props.activeSelection.model;
                return (
                  <button
                    key={model.slug}
                    type="button"
                    className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors hover:bg-muted/80"
                    onClick={() => {
                      selectModel(props.activeSelection, model);
                      close();
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {getTriggerDisplayModelLabel(model)}
                    </span>
                    {selected ? <CheckIcon className="size-3.5 text-muted-foreground" /> : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {activeSubmenu === "provider" ? (
            <div className="absolute bottom-0 left-[calc(100%+0.375rem)] max-h-72 w-60 overflow-y-auto rounded-xl border border-border/70 bg-popover p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.32),inset_0_1px_0_color-mix(in_oklab,var(--foreground)_7%,transparent)] dark:shadow-[0_20px_58px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.055)]">
              <div className="px-2 pb-1.5 pt-1 text-[11px] font-medium text-muted-foreground">
                Provider
              </div>
              {selectableProviderEntries.map((entry) => {
                const selected = entry.instanceId === props.activeSelection.instanceId;
                const models = props.modelOptionsByInstance.get(entry.instanceId) ?? [];
                const firstModel = models[0];
                return (
                  <button
                    key={entry.instanceId}
                    type="button"
                    disabled={!firstModel}
                    className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => {
                      if (!firstModel) return;
                      selectModel(
                        { instanceId: entry.instanceId, model: firstModel.slug },
                        firstModel,
                      );
                      close();
                    }}
                  >
                    <ProviderQuickPickerIcon entry={entry} className="size-4" />
                    <span className="min-w-0 flex-1 truncate">{entry.displayName}</span>
                    {selected ? <CheckIcon className="size-3.5 text-muted-foreground" /> : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {activeSelectDescriptor ? (
            <div className="absolute bottom-0 left-[calc(100%+0.375rem)] w-56 rounded-xl border border-border/70 bg-popover p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.32),inset_0_1px_0_color-mix(in_oklab,var(--foreground)_7%,transparent)] dark:shadow-[0_20px_58px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.055)]">
              <div className="px-2 pb-1.5 pt-1 text-[11px] font-medium text-muted-foreground">
                {activeSelectDescriptor.label}
              </div>
              {activeSelectDescriptor.options.map((option) => {
                const selected = getProviderOptionCurrentValue(activeSelectDescriptor) === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors hover:bg-muted/80"
                    onClick={() => {
                      const nextDescriptors = updateDescriptorValue(
                        props.descriptors,
                        activeSelectDescriptor.id,
                        option.id,
                      );
                      props.onSelectionChange({
                        ...props.activeSelection,
                        options: buildProviderOptionSelectionsFromDescriptors(nextDescriptors) ?? [],
                      });
                      close();
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {selected ? <CheckIcon className="size-3.5 text-muted-foreground" /> : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function joinProjectPath(base: string, name: string): string {
  const sep = /\\/.test(base) && !base.includes("/") ? "\\" : "/";
  return `${base.replace(/[\\/]+$/, "")}${sep}${name}`;
}

function sanitizeFolderName(name: string): string {
  return name
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

export function CodeEditorChatBar({ className }: { className?: string }) {
  const projects = useProjects();
  const projectOrder = useUiStateStore((store) => store.projectOrder);
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const settings = usePrimarySettings();
  const primaryEnvironment = usePrimaryEnvironment();
  const providerStatuses = useAtomValue(primaryServerProvidersAtom);
  const { handleNewThread } = useHandleNewThread();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const updateProject = useAtomCommand(projectEnvironment.update, { reportFailure: false });
  const setComposerDraftPrompt = useComposerDraftStore((store) => store.setPrompt);
  const setDraftThreadContext = useComposerDraftStore((store) => store.setDraftThreadContext);
  const getDraftSessionByLogicalProjectKey = useComposerDraftStore(
    (store) => store.getDraftSessionByLogicalProjectKey,
  );

  const orderedProjects = useMemo(
    () =>
      orderItemsByPreferredIds({
        items: projects,
        preferredIds: projectOrder,
        getId: getProjectOrderKey,
        getPreferenceIds: (project) => [
          getProjectOrderKey(project),
          legacyProjectCwdPreferenceKey(project.workspaceRoot),
        ],
      }),
    [projectOrder, projects],
  );

  const [selectedProjectRef, setSelectedProjectRef] = useState<ScopedProjectRef | null>(null);
  const selectedProject = useMemo(() => {
    if (selectedProjectRef) {
      return (
        orderedProjects.find(
          (project) =>
            project.id === selectedProjectRef.projectId &&
            project.environmentId === selectedProjectRef.environmentId,
        ) ?? null
      );
    }
    return orderedProjects[0] ?? null;
  }, [orderedProjects, selectedProjectRef]);

  const activeProjectRef: ScopedProjectRef | null = selectedProject
    ? scopeProjectRef(selectedProject.environmentId, selectedProject.id)
    : selectedProjectRef;

  const projectChipTitle = selectedProject?.title ?? (selectedProjectRef ? "New project" : null);

  const gitStatusQuery = useEnvironmentQuery(
    selectedProject
      ? vcsEnvironment.status({
          environmentId: selectedProject.environmentId,
          input: { cwd: selectedProject.workspaceRoot },
        })
      : null,
  );
  const branchName = gitStatusQuery.data?.refName ?? null;

  const [prompt, setPrompt] = useState("");
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>(DEFAULT_RUNTIME_MODE);
  const [submitting, setSubmitting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [runtimeMenuOpen, setRuntimeMenuOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [pickerView, setPickerView] = useState<PickerView>("projects");
  const [projectQuery, setProjectQuery] = useState("");
  const [nameProjectOpen, setNameProjectOpen] = useState(false);
  const [projectName, setProjectName] = useState("New project");
  const [dictationPhase, setDictationPhase] = useState(() => getDictationSnapshot().phase);
  const [localModelSelection, setLocalModelSelection] = useState<ModelSelection | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const runtimeMenuRef = useRef<HTMLDivElement>(null);
  const chatBarShellRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef(prompt);
  const dictationTargetId = useId();
  promptRef.current = prompt;

  const activeRuntimeMode = RUNTIME_MODE_BY_ID[runtimeMode];
  const ActiveRuntimeIcon = activeRuntimeMode.icon;
  const [runtimeMenuPlacement, setRuntimeMenuPlacement] = useState<"above" | "below">("below");

  useEffect(() => subscribeDictation(() => setDictationPhase(getDictationSnapshot().phase)), []);

  useEffect(() => {
    if (!pickerOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (pickerRef.current?.contains(target)) return;
      setPickerOpen(false);
      setPickerView("projects");
      setProjectQuery("");
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPickerOpen(false);
      setPickerView("projects");
      setProjectQuery("");
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [pickerOpen]);

  useEffect(() => {
    if (!runtimeMenuOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (chatBarShellRef.current?.contains(target)) return;
      setRuntimeMenuOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setRuntimeMenuOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [runtimeMenuOpen]);

  useEffect(() => {
    if (!modelPickerOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setModelPickerOpen(false);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modelPickerOpen]);

  useLayoutEffect(() => {
    if (!runtimeMenuOpen) return;
    const shell = chatBarShellRef.current;
    if (!shell) return;

    const updatePlacement = () => {
      const rect = shell.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const preferredHeight = 280;
      // Prefer below (empty/start UI). Flip above when the bar sits near the
      // bottom — e.g. active coding with the composer docked low.
      if (spaceBelow >= preferredHeight) {
        setRuntimeMenuPlacement("below");
        return;
      }
      if (spaceAbove >= preferredHeight) {
        setRuntimeMenuPlacement("above");
        return;
      }
      setRuntimeMenuPlacement(spaceBelow >= spaceAbove ? "below" : "above");
    };

    updatePlacement();
    window.addEventListener("resize", updatePlacement);
    return () => window.removeEventListener("resize", updatePlacement);
  }, [runtimeMenuOpen]);

  useEffect(() => {
    return registerDictationTarget({
      id: `code-chat-bar:${dictationTargetId}`,
      focus: () => textareaRef.current?.focus(),
      insertText: (text) => {
        const current = promptRef.current;
        const needsSpace = current.length > 0 && !/\s$/.test(current);
        setPrompt(`${current}${needsSpace ? " " : ""}${text}`);
        return true;
      },
    });
  }, [dictationTargetId]);

  const filteredProjects = useMemo(() => {
    const query = projectQuery.trim().toLowerCase();
    if (!query) return orderedProjects;
    return orderedProjects.filter((project) => {
      return (
        project.title.toLowerCase().includes(query) ||
        project.workspaceRoot.toLowerCase().includes(query)
      );
    });
  }, [orderedProjects, projectQuery]);

  const providerInstanceEntries = useMemo(
    () =>
      sortProviderInstanceEntries(
        applyProviderInstanceSettings(deriveProviderInstanceEntries(providerStatuses), settings),
      ),
    [providerStatuses, settings],
  );
  const modelOptionsByInstance = useMemo(
    () => getCustomModelOptionsByInstance(settings, providerStatuses),
    [settings, providerStatuses],
  );
  const fallbackModelSelection = useMemo(
    () => resolveAppModelSelectionState(settings, providerStatuses),
    [settings, providerStatuses],
  );
  const activeModelSelection =
    selectedProject?.defaultModelSelection ?? localModelSelection ?? fallbackModelSelection;
  const activeProviderEntry = useMemo(
    () =>
      providerInstanceEntries.find(
        (entry) => entry.instanceId === activeModelSelection.instanceId,
      ) ?? null,
    [activeModelSelection.instanceId, providerInstanceEntries],
  );
  const activeServerModel = useMemo(
    () =>
      activeProviderEntry?.models.find((model) => model.slug === activeModelSelection.model) ??
      activeProviderEntry?.models[0] ??
      null,
    [activeModelSelection.model, activeProviderEntry],
  );
  const activeModelOptionDescriptors = useMemo(
    () =>
      activeServerModel
        ? getProviderOptionDescriptors({
            caps: activeServerModel.capabilities ?? { optionDescriptors: [] },
            selections: activeModelSelection.options,
          })
        : [],
    [activeModelSelection.options, activeServerModel],
  );

  const selectProject = useCallback((projectRef: ScopedProjectRef) => {
    setSelectedProjectRef(projectRef);
    setPickerOpen(false);
    setModelPickerOpen(false);
    setPickerView("projects");
    setProjectQuery("");
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const createAndSelectProject = useCallback(
    async (input: {
      readonly environmentId: EnvironmentId;
      readonly cwd: string;
      readonly title?: string;
    }) => {
      const projectId = newProjectId();
      const createResult = await createProject({
        environmentId: input.environmentId,
        input: {
          projectId,
          title: input.title?.trim() || inferProjectTitleFromPath(input.cwd),
          workspaceRoot: input.cwd,
          createWorkspaceRootIfMissing: true,
          defaultModelSelection: {
            instanceId: ProviderInstanceId.make("codex"),
            model: DEFAULT_MODEL,
          },
        },
      });
      if (createResult._tag === "Failure") {
        if (!isAtomCommandInterrupted(createResult)) {
          const error = squashAtomCommandFailure(createResult);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: "Failed to add project",
              description: error instanceof Error ? error.message : "An error occurred.",
            }),
          );
        }
        return null;
      }
      const ref = scopeProjectRef(input.environmentId, projectId);
      setSelectedProjectRef(ref);
      setPickerOpen(false);
      setModelPickerOpen(false);
      setPickerView("projects");
      setNameProjectOpen(false);
      return ref;
    },
    [createProject],
  );

  const handleUseExistingFolder = useCallback(async () => {
    const environmentId = primaryEnvironment?.environmentId;
    if (!environmentId) {
      toastManager.add({
        type: "error",
        title: "No environment",
        description: "Connect to a server before adding a project.",
      });
      return;
    }
    const api = readLocalApi() ?? ensureLocalApi();
    if (!api?.dialogs.pickFolder) {
      toastManager.add({
        type: "error",
        title: "Folder picker unavailable",
        description: "Open the desktop app to choose an existing folder.",
      });
      return;
    }
    const pickedPath = await api.dialogs.pickFolder(
      environmentId ? { targetEnvironmentId: environmentId } : undefined,
    );
    if (!pickedPath) return;
    await createAndSelectProject({ environmentId, cwd: pickedPath });
  }, [createAndSelectProject, primaryEnvironment?.environmentId]);

  const handleStartFromScratch = useCallback(() => {
    setProjectName("New project");
    setPickerOpen(false);
    setNameProjectOpen(true);
  }, []);

  const handleSaveNamedProject = useCallback(async () => {
    const environmentId = primaryEnvironment?.environmentId;
    if (!environmentId) {
      toastManager.add({
        type: "error",
        title: "No environment",
        description: "Connect to a server before adding a project.",
      });
      return;
    }
    const folderName = sanitizeFolderName(projectName);
    if (!folderName) {
      toastManager.add({
        type: "error",
        title: "Name required",
        description: "Enter a short project name.",
      });
      return;
    }

    const baseDirectory = settings.addProjectBaseDirectory?.trim() ?? "";
    let parentDirectory = baseDirectory;
    if (!parentDirectory) {
      const api = readLocalApi() ?? ensureLocalApi();
      if (!api?.dialogs.pickFolder) {
        toastManager.add({
          type: "error",
          title: "Choose a parent folder",
          description: "Set an add-project base directory in Settings, or use the desktop app.",
        });
        return;
      }
      const picked = await api.dialogs.pickFolder(
        primaryEnvironment?.environmentId
          ? { targetEnvironmentId: primaryEnvironment.environmentId }
          : undefined,
      );
      if (!picked) return;
      parentDirectory = picked;
    }

    await createAndSelectProject({
      environmentId,
      cwd: joinProjectPath(parentDirectory, folderName),
      title: folderName,
    });
  }, [
    createAndSelectProject,
    primaryEnvironment?.environmentId,
    projectName,
    settings.addProjectBaseDirectory,
  ]);

  const saveModelSelection = useCallback(
    async (nextSelection: ModelSelection) => {
      setLocalModelSelection(nextSelection);
      setModelPickerOpen(false);

      if (!selectedProject) {
        requestAnimationFrame(() => textareaRef.current?.focus());
        return;
      }

      const result = await updateProject({
        environmentId: selectedProject.environmentId,
        input: {
          projectId: selectedProject.id,
          defaultModelSelection: nextSelection,
        },
      });

      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: "Could not save model selection",
            description: error instanceof Error ? error.message : "An error occurred.",
          }),
        );
        return;
      }

      requestAnimationFrame(() => textareaRef.current?.focus());
    },
    [selectedProject, updateProject],
  );

  const submit = useCallback(async () => {
    const text = prompt.trim();
    if (!text || submitting) return;

    let projectRef = activeProjectRef;
    if (!projectRef) {
      setPickerOpen(true);
      setPickerView("projects");
      toastManager.add({
        type: "error",
        title: "Choose a project",
        description: "Pick a project before sending.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const project = selectedProject;
      const logicalKey = project
        ? deriveLogicalProjectKeyFromSettings(project, projectGroupingSettings)
        : scopedProjectKey(projectRef);

      const navigationResult = await settlePromise(() => handleNewThread(projectRef, { envMode: "local" }));
      if (navigationResult._tag === "Failure") {
        const error = squashAtomCommandFailure(navigationResult);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: "Could not start chat",
            description: error instanceof Error ? error.message : "An error occurred.",
          }),
        );
        return;
      }

      const draft = getDraftSessionByLogicalProjectKey(logicalKey);
      if (draft) {
        setComposerDraftPrompt(draft.draftId, text);
        setDraftThreadContext(draft.draftId, { runtimeMode });
      }
      setPrompt("");
    } finally {
      setSubmitting(false);
    }
  }, [
    getDraftSessionByLogicalProjectKey,
    handleNewThread,
    projectGroupingSettings,
    prompt,
    runtimeMode,
    selectedProject,
    activeProjectRef,
    setComposerDraftPrompt,
    setDraftThreadContext,
    submitting,
  ]);

  return (
    <>
      <div ref={chatBarShellRef} className={cn("relative w-full", className)}>
        <div className="flex w-full flex-col items-stretch">
          <div ref={pickerRef} className="relative z-20 mb-1.5 w-full">
            <button
              type="button"
              className={cn(
                "flex w-full cursor-pointer items-center gap-2 rounded-t-xl rounded-b-md border border-border/60 bg-card/80 px-3 py-2 text-left text-xs text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:bg-accent/60 hover:text-foreground dark:bg-card/50",
              )}
              aria-label={selectedProject ? "Change project" : "Choose project"}
              aria-expanded={pickerOpen}
              aria-haspopup="listbox"
              onClick={() => {
                setRuntimeMenuOpen(false);
                setPickerOpen((open) => {
                  const next = !open;
                  if (!next) {
                    setPickerView("projects");
                    setProjectQuery("");
                  } else {
                    setPickerView("projects");
                  }
                  return next;
                });
              }}
            >
              {projectChipTitle ? (
                <>
                  {selectedProject ? (
                    <ProjectFavicon
                      environmentId={selectedProject.environmentId}
                      cwd={selectedProject.workspaceRoot}
                      className="size-3.5"
                    />
                  ) : (
                    <FolderIcon className="size-3.5" />
                  )}
                  <span className="truncate font-medium text-foreground/90">{projectChipTitle}</span>
                  <span className="text-border">·</span>
                  <LaptopIcon className="size-3 opacity-70" />
                  <span>Local</span>
                  {branchName ? (
                    <>
                      <span className="text-border">·</span>
                      <GitBranchIcon className="size-3 opacity-70" />
                      <span className="truncate">{branchName}</span>
                    </>
                  ) : null}
                  <ChevronDownIcon
                    className={cn(
                      "ml-auto size-3.5 shrink-0 opacity-70 transition-transform",
                      pickerOpen && "rotate-180",
                    )}
                  />
                </>
              ) : (
                <>
                  <FolderIcon className="size-3.5" />
                  <span className="font-medium text-foreground/90">Choose project</span>
                  <ChevronDownIcon
                    className={cn(
                      "ml-auto size-3.5 shrink-0 opacity-70 transition-transform",
                      pickerOpen && "rotate-180",
                    )}
                  />
                </>
              )}
            </button>

            {pickerOpen ? (
              <div
                role="listbox"
                className="absolute top-full left-0 right-0 z-30 mt-1.5 overflow-hidden rounded-2xl border border-border/70 bg-card/95 text-foreground shadow-lg backdrop-blur-md dark:bg-card/60"
              >
                {pickerView === "projects" ? (
                  <div className="flex flex-col">
                    <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2.5">
                      <SearchIcon className="size-3.5 text-muted-foreground" />
                      <input
                        value={projectQuery}
                        onChange={(event) => setProjectQuery(event.target.value)}
                        placeholder="Search projects"
                        className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
                        autoFocus
                      />
                    </div>
                    <div className="max-h-64 overflow-y-auto py-1">
                      {filteredProjects.length === 0 ? (
                        <p className="px-3 py-4 text-sm text-muted-foreground">No projects found.</p>
                      ) : (
                        filteredProjects.map((project) => {
                          const key = getProjectOrderKey(project);
                          const projectRef = scopeProjectRef(project.environmentId, project.id);
                          const selected = activeProjectRef
                            ? activeProjectRef.projectId === project.id &&
                              activeProjectRef.environmentId === project.environmentId
                            : false;
                          return (
                            <button
                              key={key}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={cn(
                                "flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-accent",
                                selected && "bg-accent/70",
                              )}
                              onClick={() => selectProject(projectRef)}
                            >
                              <ProjectFavicon
                                environmentId={project.environmentId}
                                cwd={project.workspaceRoot}
                                className="size-3.5"
                              />
                              <span className="truncate">{project.title}</span>
                            </button>
                          );
                        })
                      )}
                    </div>
                    <div className="border-t border-border/60 p-1">
                      <button
                        type="button"
                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent"
                        onClick={() => setPickerView("new-project")}
                      >
                        <PlusIcon className="size-3.5 text-muted-foreground" />
                        <span className="flex-1">New project</span>
                        <ChevronRightIcon className="size-3.5 text-muted-foreground" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col p-1">
                    <button
                      type="button"
                      className="mb-1 flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                      onClick={() => setPickerView("projects")}
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left text-sm transition-colors hover:bg-accent"
                      onClick={handleStartFromScratch}
                    >
                      <PlusIcon className="size-3.5 text-muted-foreground" />
                      Start from scratch
                    </button>
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left text-sm transition-colors hover:bg-accent"
                      onClick={() => void handleUseExistingFolder()}
                    >
                      <FolderIcon className="size-3.5 text-muted-foreground" />
                      Use an existing folder
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div
            className={cn(
              "relative w-full rounded-[22px] border border-border/70 bg-card/95 p-3 shadow-[0_16px_48px_rgba(0,0,0,0.18)] backdrop-blur-md dark:bg-card/55 dark:shadow-[0_20px_60px_rgba(0,0,0,0.45)]",
              modelPickerOpen ? "z-40" : "z-10",
            )}
          >
            <textarea
              ref={textareaRef}
              value={prompt}
              rows={2}
              placeholder="Do anything"
              className="min-h-14 w-full resize-none bg-transparent px-2 py-1.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/70"
              onFocus={() => activateDictationTarget(`code-chat-bar:${dictationTargetId}`)}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void submit();
                }
              }}
            />

            <div className="mt-1 flex items-center justify-between gap-2 px-1">
              <div className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  aria-label="Add"
                  className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  onClick={() => {
                    setRuntimeMenuOpen(false);
                    setPickerView("projects");
                    setPickerOpen(true);
                  }}
                >
                  <PlusIcon className="size-3.5" />
                </button>
                <div className="relative">
                <button
                  type="button"
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                      runtimeMode === "full-access"
                        ? "border-primary/35 bg-primary/10 text-primary"
                        : runtimeMode === "approval-required"
                          ? "border-border/70 bg-background/50 text-foreground/80 hover:bg-accent"
                          : "border-border/50 bg-background/40 text-foreground/75 hover:bg-accent",
                    )}
                    aria-label={`Access mode: ${activeRuntimeMode.label}`}
                    aria-expanded={runtimeMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => {
                      setPickerOpen(false);
                      setRuntimeMenuOpen((open) => !open);
                    }}
                  >
                    <ActiveRuntimeIcon className="size-3.5" />
                    <span>{activeRuntimeMode.label}</span>
                  </button>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <CodeModelQuickPicker
                  open={modelPickerOpen}
                  activeSelection={activeModelSelection}
                  fallbackSelection={fallbackModelSelection}
                  providerInstanceEntries={providerInstanceEntries}
                  modelOptionsByInstance={modelOptionsByInstance}
                  descriptors={activeModelOptionDescriptors}
                  onOpenChange={(open) => {
                    setPickerOpen(false);
                    setRuntimeMenuOpen(false);
                    setModelPickerOpen(open);
                  }}
                  onSelectionChange={(selection) => {
                    void saveModelSelection(selection);
                  }}
                />
                <button
                  type="button"
                  aria-label={dictationPhase === "listening" ? "Stop dictation" : "Voice dictation"}
                  aria-pressed={dictationPhase === "listening"}
                  className={cn(
                    "inline-flex size-8 cursor-pointer items-center justify-center rounded-full transition-colors",
                    dictationPhase === "listening"
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                  onClick={() => {
                    activateDictationTarget(`code-chat-bar:${dictationTargetId}`);
                    toggleDictation();
                  }}
                >
                  <MicIcon className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Send"
                  disabled={!prompt.trim() || submitting}
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full bg-foreground/10 text-foreground transition-colors hover:bg-foreground/15 disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => void submit()}
                >
                  <ArrowUpIcon className="size-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {runtimeMenuOpen ? (
          <div
            ref={runtimeMenuRef}
            role="menu"
            className={cn(
              "absolute left-0 z-40 w-full overflow-hidden rounded-2xl border border-border/70 bg-card/95 p-1.5 text-foreground shadow-[0_16px_40px_rgba(0,0,0,0.18)] backdrop-blur-md dark:bg-card/70 dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)]",
              runtimeMenuPlacement === "below" ? "top-full mt-2" : "bottom-full mb-2",
            )}
          >
            <div className="px-2.5 pb-1.5 pt-1.5">
              <p className="text-[11px] font-medium text-muted-foreground">
                How should the agent act?
              </p>
            </div>
            <div className="flex flex-col gap-0.5">
              {RUNTIME_MODE_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = option.mode === runtimeMode;
                return (
                  <button
                    key={option.mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    className={cn(
                      "flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-accent/80",
                      selected && "bg-accent/60",
                    )}
                    onClick={() => {
                      setRuntimeMode(option.mode);
                      setRuntimeMenuOpen(false);
                    }}
                  >
                    <span
                      className={cn(
                        "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full",
                        selected
                          ? "bg-primary/15 text-primary"
                          : "bg-muted/60 text-muted-foreground",
                      )}
                    >
                      <Icon className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-foreground">
                        {option.label}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground/85">
                        {option.description}
                      </span>
                    </span>
                    <span className="mt-1 inline-flex size-4 shrink-0 items-center justify-center">
                      {selected ? <CheckIcon className="size-3.5 text-foreground" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <Dialog open={nameProjectOpen} onOpenChange={setNameProjectOpen}>
        <DialogPopup className="max-w-md" showCloseButton={false}>
          <DialogHeader className="relative pr-10">
            <DialogTitle>Name project</DialogTitle>
            <DialogDescription>Keep it short and recognizable.</DialogDescription>
            <button
              type="button"
              aria-label="Close"
              className="absolute end-0 top-0 inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              onClick={() => setNameProjectOpen(false)}
            >
              <XIcon className="size-4" />
            </button>
          </DialogHeader>
          <DialogPanel>
            <input
              value={projectName}
              onChange={(event) => setProjectName(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleSaveNamedProject();
                }
              }}
              className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none ring-ring/40 focus-visible:ring-2"
              autoFocus
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setNameProjectOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-[color:var(--foreground)] text-[color:var(--background)] hover:opacity-90"
              onClick={() => void handleSaveNamedProject()}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
