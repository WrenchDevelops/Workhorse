import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";

import { useLocalProfile } from "../../hooks/useLocalProfile";
import { localProfileInitial } from "../../localProfile";
import { cn } from "~/lib/utils";
import { useSidebar } from "../ui/sidebar";

/** Circular avatar that opens Account settings. */
export function SidebarSettingsAvatarButton({ className }: { className?: string }) {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const profile = useLocalProfile();

  const openAccountSettings = useCallback(() => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/settings/account" });
  }, [isMobile, navigate, setOpenMobile]);

  const initial = localProfileInitial(profile);
  const label = profile.displayName.trim() || "Account & settings";

  return (
    <button
      type="button"
      aria-label="Open account settings"
      title={label}
      className={cn(
        "flex size-8 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-border/70 bg-muted/40 text-xs font-semibold text-foreground transition-colors hover:bg-accent",
        className,
      )}
      onClick={openAccountSettings}
    >
      {profile.avatarDataUrl ? (
        <img src={profile.avatarDataUrl} alt="" className="size-full object-cover" />
      ) : (
        initial
      )}
    </button>
  );
}
