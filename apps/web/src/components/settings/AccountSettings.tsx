import { CameraIcon } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";

import { useLocalProfile } from "../../hooks/useLocalProfile";
import { usePrimarySettings, useUpdatePrimarySettings } from "../../hooks/useSettings";
import {
  fileToAvatarDataUrl,
  localProfileInitial,
  setLocalProfile,
} from "../../localProfile";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { toastManager } from "../ui/toast";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";

const TIMESTAMP_FORMAT_LABELS = {
  locale: "System default",
  "12-hour": "12-hour",
  "24-hour": "24-hour",
} as const;

export function AccountSettingsPanel() {
  const profile = useLocalProfile();
  const settings = usePrimarySettings();
  const updateSettings = useUpdatePrimarySettings();
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [savingName, setSavingName] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  useEffect(() => {
    setDisplayName(profile.displayName);
  }, [profile.displayName]);

  const saveDisplayName = useCallback(() => {
    const trimmed = displayName.trim();
    if (!trimmed) {
      toastManager.add({
        type: "error",
        title: "Name required",
        description: "Enter a name to show on your profile.",
      });
      return;
    }
    setSavingName(true);
    try {
      setLocalProfile({ displayName: trimmed });
      toastManager.add({ type: "success", title: "Name updated" });
    } finally {
      setSavingName(false);
    }
  }, [displayName]);

  const onPickPhoto = useCallback(async (file: File | null) => {
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const avatarDataUrl = await fileToAvatarDataUrl(file);
      setLocalProfile({ avatarDataUrl });
      toastManager.add({ type: "success", title: "Photo updated" });
    } catch (error) {
      toastManager.add({
        type: "error",
        title: "Couldn’t update photo",
        description: error instanceof Error ? error.message : "Try again in a moment.",
      });
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }, []);

  const clearPhoto = useCallback(() => {
    setLocalProfile({ avatarDataUrl: null });
    toastManager.add({ type: "success", title: "Photo removed" });
  }, []);

  const initial = localProfileInitial(profile);

  return (
    <SettingsPageContainer>
      <SettingsSection title="Profile">
        <SettingsRow
          title="Profile picture"
          description="Shown on the sidebar. Click the circle to upload a new photo."
          control={
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                id={fileInputId}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(event) => void onPickPhoto(event.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                disabled={uploadingPhoto}
                aria-label="Change profile picture"
                className={cn(
                  "group relative flex size-12 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-border/70 bg-muted/40 text-sm font-semibold text-foreground transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60",
                )}
                onClick={() => fileInputRef.current?.click()}
              >
                {profile.avatarDataUrl ? (
                  <img src={profile.avatarDataUrl} alt="" className="size-full object-cover" />
                ) : (
                  initial
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                  <CameraIcon className="size-4 text-white" />
                </span>
              </button>
              {profile.avatarDataUrl ? (
                <Button type="button" size="sm" variant="ghost" onClick={clearPhoto}>
                  Remove
                </Button>
              ) : null}
            </div>
          }
        />

        <SettingsRow
          title="Display name"
          description="Your name in this app. Saved on this device."
          control={
            <div className="flex w-full max-w-sm items-center gap-2 sm:w-auto">
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    saveDisplayName();
                  }
                }}
                placeholder="Your name"
                className="h-8 min-w-0 flex-1 rounded-lg border border-border/70 bg-background px-2.5 text-sm outline-none ring-ring/30 focus-visible:ring-2 sm:w-48"
              />
              <Button type="button" size="sm" disabled={savingName} onClick={saveDisplayName}>
                Save
              </Button>
            </div>
          }
        />
      </SettingsSection>

      <SettingsSection title="Preferences">
        <SettingsRow
          title="Time format"
          description="System default follows your browser or OS clock preference."
          resetAction={
            settings.timestampFormat !== DEFAULT_UNIFIED_SETTINGS.timestampFormat ? (
              <SettingResetButton
                label="time format"
                onClick={() =>
                  updateSettings({
                    timestampFormat: DEFAULT_UNIFIED_SETTINGS.timestampFormat,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={settings.timestampFormat}
              onValueChange={(value) => {
                if (value === "locale" || value === "12-hour" || value === "24-hour") {
                  updateSettings({ timestampFormat: value });
                }
              }}
            >
              <SelectTrigger className="w-full sm:w-40" aria-label="Timestamp format">
                <SelectValue>{TIMESTAMP_FORMAT_LABELS[settings.timestampFormat]}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="locale">
                  {TIMESTAMP_FORMAT_LABELS.locale}
                </SelectItem>
                <SelectItem hideIndicator value="12-hour">
                  {TIMESTAMP_FORMAT_LABELS["12-hour"]}
                </SelectItem>
                <SelectItem hideIndicator value="24-hour">
                  {TIMESTAMP_FORMAT_LABELS["24-hour"]}
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
