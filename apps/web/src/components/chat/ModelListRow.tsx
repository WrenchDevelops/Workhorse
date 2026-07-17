import { type ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { memo } from "react";
import { CheckIcon, StarIcon } from "lucide-react";
import {
  getDisplayModelName,
  getTriggerDisplayModelLabel,
  type ModelEsque,
  PROVIDER_ICON_BY_PROVIDER,
} from "./providerIconUtils";
import { ComboboxItem } from "../ui/combobox";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { cn } from "~/lib/utils";

export const ModelListRow = memo(function ModelListRow(props: {
  index: number;
  model: ModelEsque;
  /** Instance the model belongs to — the routing key used in combobox values. */
  instanceId: ProviderInstanceId;
  /** Driver kind of the instance — used for the provider icon glyph. */
  driverKind: ProviderDriverKind;
  /**
   * Display name to show in the secondary line (provider footer). Usually
   * the instance's configured `displayName` so custom instances like
   * "Codex Personal" render with their user-authored label.
   */
  providerDisplayName: string;
  providerAccentColor?: string | undefined;
  isFavorite: boolean;
  isSelected: boolean;
  showProvider: boolean;
  preferShortName?: boolean;
  useTriggerLabel?: boolean;
  showNewBadge?: boolean;
  jumpLabel?: string | null;
  disabledReason?: string | null;
  onToggleFavorite: () => void;
}) {
  const ProviderIcon = PROVIDER_ICON_BY_PROVIDER[props.driverKind] ?? null;
  const providerLabel = props.model.subProvider
    ? `${props.providerDisplayName} · ${props.model.subProvider}`
    : props.providerDisplayName;

  const row = (
    <ComboboxItem
      hideIndicator
      index={props.index}
      value={`${props.instanceId}:${props.model.slug}`}
      disabled={Boolean(props.disabledReason)}
      contentClassName="flex w-full items-center gap-2.5"
      className={cn(
        "group relative w-full !min-w-0 max-w-full cursor-pointer rounded-lg px-2.5 py-2 transition-[background-color,box-shadow,color] duration-100",
        "data-highlighted:bg-muted/70 data-highlighted:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--border)_55%,transparent)]",
        "data-selected:bg-transparent data-selected:text-foreground data-selected:ring-0",
        props.isSelected && "bg-primary/6 data-highlighted:bg-primary/10",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed data-disabled:opacity-55 data-disabled:hover:bg-transparent",
      )}
    >
      <div className="min-w-0 flex-1 text-left">
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 truncate text-[13px] font-medium leading-snug tracking-tight text-foreground/95">
            {props.useTriggerLabel
              ? getTriggerDisplayModelLabel(props.model)
              : getDisplayModelName(
                  props.model,
                  props.preferShortName ? { preferShortName: true } : undefined,
                )}
          </div>
          {props.isSelected ? (
            <CheckIcon className="size-3.5 shrink-0 text-sky-400 dark:text-sky-300" aria-hidden />
          ) : null}
          {props.showNewBadge ? (
            <span
              className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/12 px-1 py-px text-[9px] font-semibold uppercase leading-none tracking-wider text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200"
              aria-label="New model"
            >
              New
            </span>
          ) : null}
        </div>
        {props.showProvider && (
          <div className="mt-0.5 flex items-center gap-1.5">
            {ProviderIcon ? (
              <ProviderIcon className="size-3 shrink-0 opacity-70" aria-hidden />
            ) : null}
            <span className="truncate text-[11px] font-normal leading-snug text-muted-foreground/65">
              {providerLabel}
            </span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {props.jumpLabel ? (
          <Kbd className="h-5 min-w-0 rounded-md border-border/50 bg-muted/50 px-1.5 font-mono text-[10px] text-muted-foreground/80">
            {props.jumpLabel}
          </Kbd>
        ) : null}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                className={cn(
                  "size-7 shrink-0 cursor-pointer text-muted-foreground/55 opacity-0 transition-[color,opacity,background-color] hover:bg-transparent hover:text-foreground group-hover:opacity-100 group-focus-within:opacity-100 data-highlighted:opacity-100",
                  props.isFavorite && "text-amber-400 opacity-100 hover:text-amber-300",
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  props.onToggleFavorite();
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                }}
                disabled={Boolean(props.disabledReason)}
                aria-label={props.isFavorite ? "Remove from favorites" : "Add to favorites"}
              >
                <StarIcon
                  className={cn("size-3.5", props.isFavorite && "fill-current text-amber-400")}
                />
              </Button>
            }
          />
          <TooltipPopup side="top" align="center">
            {props.isFavorite ? "Remove from favorites" : "Add to favorites"}
          </TooltipPopup>
        </Tooltip>
      </div>
    </ComboboxItem>
  );

  if (!props.disabledReason) {
    return row;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={row} />
      <TooltipPopup side="left" align="center" className="max-w-64 text-balance leading-snug">
        {props.disabledReason}
      </TooltipPopup>
    </Tooltip>
  );
});
