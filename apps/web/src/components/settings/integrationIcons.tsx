import simpleIcons from "@iconify-json/simple-icons/icons.json";
import { Icon, addCollection } from "@iconify/react";
import { useMemo } from "react";

import { cn } from "~/lib/utils";

addCollection(simpleIcons);

export const integrationIcons = {
  git: "simple-icons:git",
  "github-cli": "simple-icons:github",
  vercel: "simple-icons:vercel",
  cloudflare: "simple-icons:cloudflare",
  railway: "simple-icons:railway",
  firebase: "simple-icons:firebase",
  supabase: "simple-icons:supabase",
  docker: "simple-icons:docker",
  kubernetes: "simple-icons:kubernetes",
  terraform: "simple-icons:terraform",
  prisma: "simple-icons:prisma",
  postgresql: "simple-icons:postgresql",
  redis: "simple-icons:redis",
  tmux: "simple-icons:tmux",
  stripe: "simple-icons:stripe",
  resend: "simple-icons:resend",
  twilio: "simple-icons:twilio",
  playwright: "simple-icons:playwright",
  puppeteer: "simple-icons:puppeteer",
  "one-password": "simple-icons:1password",
  ffmpeg: "simple-icons:ffmpeg",
  ngrok: "simple-icons:ngrok",
} as const;

export type IntegrationIconId = keyof typeof integrationIcons;

function initialsForName(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/u)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function IntegrationLogo({
  integrationId,
  name,
  size = "md",
  className,
}: {
  readonly integrationId: string;
  readonly name: string;
  readonly size?: "sm" | "md" | "lg";
  readonly className?: string;
}) {
  const icon = integrationIcons[integrationId as IntegrationIconId];
  const initials = useMemo(() => initialsForName(name), [name]);
  const iconSize = size === "lg" ? 22 : size === "sm" ? 18 : 20;

  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background text-primary transition-colors group-hover:border-border group-hover:bg-muted/30 group-hover:text-foreground",
        size === "lg" ? "size-11 rounded-xl" : "size-9",
        className,
      )}
      aria-label={`${name} logo`}
      role="img"
    >
      {icon ? (
        <Icon
          icon={icon}
          width={iconSize}
          height={iconSize}
          aria-hidden="true"
          className="text-current"
        />
      ) : (
        <span className="font-mono text-[11px] font-semibold">{initials}</span>
      )}
    </span>
  );
}

