const LOCAL_PROFILE_STORAGE_KEY = "app:local-profile";
const MAX_AVATAR_DIMENSION = 256;
const MAX_AVATAR_DATA_URL_CHARS = 400_000;

export type LocalProfile = {
  readonly displayName: string;
  readonly avatarDataUrl: string | null;
};

const DEFAULT_LOCAL_PROFILE: LocalProfile = {
  displayName: "",
  avatarDataUrl: null,
};

type Listener = () => void;

const listeners = new Set<Listener>();

function readStoredProfile(): LocalProfile {
  if (typeof window === "undefined") return DEFAULT_LOCAL_PROFILE;
  try {
    const raw = window.localStorage.getItem(LOCAL_PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_LOCAL_PROFILE;
    const parsed = JSON.parse(raw) as Partial<LocalProfile>;
    return {
      displayName: typeof parsed.displayName === "string" ? parsed.displayName : "",
      avatarDataUrl:
        typeof parsed.avatarDataUrl === "string" && parsed.avatarDataUrl.startsWith("data:image/")
          ? parsed.avatarDataUrl
          : null,
    };
  } catch {
    return DEFAULT_LOCAL_PROFILE;
  }
}

let cachedProfile = readStoredProfile();

function writeProfile(next: LocalProfile): void {
  cachedProfile = next;
  try {
    window.localStorage.setItem(LOCAL_PROFILE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Quota / private mode — keep in-memory so the session still works.
  }
  for (const listener of listeners) listener();
}

export function getLocalProfile(): LocalProfile {
  return cachedProfile;
}

export function setLocalProfile(patch: Partial<LocalProfile>): LocalProfile {
  const next: LocalProfile = {
    displayName: patch.displayName ?? cachedProfile.displayName,
    avatarDataUrl:
      patch.avatarDataUrl === undefined ? cachedProfile.avatarDataUrl : patch.avatarDataUrl,
  };
  writeProfile(next);
  return next;
}

export function subscribeLocalProfile(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function localProfileInitial(profile: LocalProfile = cachedProfile): string {
  const fromName = profile.displayName.trim().charAt(0);
  if (fromName) return fromName.toUpperCase();
  return "?";
}

export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose an image file.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      MAX_AVATAR_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not process that image.");
    context.drawImage(image, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    if (dataUrl.length > MAX_AVATAR_DATA_URL_CHARS) {
      throw new Error("That image is too large. Try a smaller photo.");
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read that image."));
    image.src = src;
  });
}
