import { insertDictationTranscript } from "./dictationTarget";
import { workhorseFetch, type OpenWhisprStatus } from "~/lib/workhorseApi";

export type DictationPhase = "idle" | "listening" | "processing";

export type DictationProvider = "browser" | "openwhispr";

export type DictationSnapshot = {
  readonly phase: DictationPhase;
  readonly interimTranscript: string;
  readonly error: string | null;
  readonly supported: boolean;
  readonly provider: DictationProvider;
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onaudiostart: ((event: Event) => void) | null;
  onerror: ((event: Event & { error?: string }) => void) | null;
  onend: ((event: Event) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const listeners = new Set<() => void>();

let snapshot: DictationSnapshot = {
  phase: "idle",
  interimTranscript: "",
  error: null,
  supported:
    typeof window !== "undefined" &&
    (getSpeechRecognitionConstructor() !== null ||
      typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia),
  provider: "browser",
};

let recognition: SpeechRecognitionLike | null = null;
let mediaRecorder: MediaRecorder | null = null;
let mediaStream: MediaStream | null = null;
let recordedChunks: Blob[] = [];
let stopRequested = false;
let finalBuffer = "";

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const candidate = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

function emit(next: DictationSnapshot): void {
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

function update(partial: Partial<DictationSnapshot>): void {
  emit({ ...snapshot, ...partial });
}

function appendTranscriptPiece(piece: string): void {
  const normalized = piece.replace(/\s+/g, " ").trim();
  if (!normalized) return;
  finalBuffer = finalBuffer ? `${finalBuffer} ${normalized}` : normalized;
}

function dictationErrorMessage(code: string): string {
  switch (code) {
    case "not-allowed":
      return "Microphone permission denied.";
    case "network":
      return "Dictation needs an internet connection (browser speech). No API key required.";
    case "service-not-allowed":
      return "Speech recognition is blocked in this environment.";
    case "audio-capture":
      return "No microphone was found.";
    default:
      return `Dictation failed (${code}).`;
  }
}

function flushTranscript(): void {
  const text = finalBuffer.trim();
  finalBuffer = "";
  if (!text) return;
  const inserted = insertDictationTranscript(text);
  if (!inserted) {
    update({
      error: "No active chat box to paste into. Focus a composer first.",
    });
  }
}

function cleanupRecognition(): void {
  if (!recognition) return;
  recognition.onresult = null;
  recognition.onerror = null;
  recognition.onend = null;
  recognition.onaudiostart = null;
  recognition = null;
}

function cleanupMediaRecorder(): void {
  if (mediaRecorder) {
    mediaRecorder.ondataavailable = null;
    mediaRecorder.onstop = null;
    mediaRecorder = null;
  }
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
    mediaStream = null;
  }
  recordedChunks = [];
}

function createRecognition(): SpeechRecognitionLike | null {
  const Ctor = getSpeechRecognitionConstructor();
  if (!Ctor) return null;
  const instance = new Ctor();
  instance.continuous = true;
  instance.interimResults = true;
  instance.lang = typeof navigator !== "undefined" ? navigator.language || "en-US" : "en-US";
  return instance;
}

async function probeOpenWhispr(): Promise<boolean> {
  try {
    const status = await workhorseFetch<OpenWhisprStatus>("/openwhispr/status");
    return status.available;
  } catch {
    return false;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read audio"));
    reader.readAsDataURL(blob);
  });
}

async function startOpenWhisprDictation(): Promise<boolean> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    return false;
  }
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    const mimeType = MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : "audio/mp4";
    mediaRecorder = new MediaRecorder(mediaStream, { mimeType });
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) recordedChunks.push(event.data);
    };
    mediaRecorder.onstop = () => {
      void (async () => {
        update({ phase: "processing", interimTranscript: "" });
        try {
          const blob = new Blob(recordedChunks, { type: mimeType });
          const audioBase64 = await blobToBase64(blob);
          const result = await workhorseFetch<{ ok: true; text: string } | { ok: false; error: string }>(
            "/openwhispr/transcribe",
            {
              method: "POST",
              body: JSON.stringify({ audioBase64, contentType: mimeType }),
            },
          );
          if (result.ok && result.text.trim()) {
            finalBuffer = result.text.trim();
            flushTranscript();
          } else {
            update({
              error:
                !result.ok
                  ? result.error
                  : "OpenWhispr returned empty transcript; try browser speech.",
            });
          }
        } catch (cause) {
          update({
            error:
              cause instanceof Error
                ? cause.message
                : "OpenWhispr transcription failed; try again or use browser speech.",
          });
        } finally {
          cleanupMediaRecorder();
          update({ phase: "idle", interimTranscript: "" });
        }
      })();
    };
    stopRequested = false;
    finalBuffer = "";
    update({
      phase: "listening",
      interimTranscript: "",
      error: null,
      supported: true,
      provider: "openwhispr",
    });
    mediaRecorder.start();
    return true;
  } catch (cause) {
    cleanupMediaRecorder();
    update({
      error: cause instanceof Error ? cause.message : "Could not access microphone.",
      phase: "idle",
      provider: "browser",
    });
    return false;
  }
}

function startBrowserDictation(): void {
  const instance = createRecognition();
  if (!instance) {
    update({
      supported: false,
      error: "Dictation is not supported in this browser.",
      phase: "idle",
      provider: "browser",
    });
    return;
  }

  stopRequested = false;
  finalBuffer = "";
  recognition = instance;
  update({
    phase: "listening",
    interimTranscript: "",
    error: null,
    supported: true,
    provider: "browser",
  });

  instance.onresult = (event) => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      if (!result) continue;
      const piece = result[0]?.transcript ?? "";
      if (result.isFinal) {
        appendTranscriptPiece(piece);
      } else {
        interim += piece;
      }
    }
    update({
      interimTranscript: interim,
      phase: "listening",
    });
  };

  instance.onerror = (event) => {
    const code = event.error ?? "unknown";
    stopRequested = true;
    if (code === "aborted" || code === "no-speech") {
      return;
    }
    update({
      error: dictationErrorMessage(code),
      phase: "idle",
      interimTranscript: "",
    });
    cleanupRecognition();
  };

  instance.onend = () => {
    cleanupRecognition();
    if (!stopRequested && snapshot.phase === "listening") {
      startBrowserDictation();
      return;
    }
    update({ phase: "processing", interimTranscript: "" });
    flushTranscript();
    update({ phase: "idle", interimTranscript: "" });
  };

  try {
    instance.start();
  } catch (cause) {
    cleanupRecognition();
    update({
      phase: "idle",
      error: cause instanceof Error ? cause.message : "Could not start dictation.",
      interimTranscript: "",
    });
  }
}

export function getDictationSnapshot(): DictationSnapshot {
  return snapshot;
}

export function subscribeDictation(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isDictationSupported(): boolean {
  return (
    getSpeechRecognitionConstructor() !== null ||
    (typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia)
  );
}

export function startDictation(): void {
  if (snapshot.phase === "listening" || snapshot.phase === "processing") {
    return;
  }

  void (async () => {
    const preferOpenWhispr = await probeOpenWhispr();
    if (preferOpenWhispr) {
      const started = await startOpenWhisprDictation();
      if (started) return;
    }
    startBrowserDictation();
  })();
}

export function stopDictation(): void {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    stopRequested = true;
    update({ phase: "processing" });
    try {
      mediaRecorder.stop();
    } catch {
      cleanupMediaRecorder();
      update({ phase: "idle", interimTranscript: "" });
    }
    return;
  }

  if (!recognition) {
    update({ phase: "idle", interimTranscript: "" });
    return;
  }
  stopRequested = true;
  update({ phase: "processing" });
  try {
    recognition.stop();
  } catch {
    cleanupRecognition();
    flushTranscript();
    update({ phase: "idle", interimTranscript: "" });
  }
}

export function toggleDictation(): void {
  if (snapshot.phase === "listening" || snapshot.phase === "processing") {
    stopDictation();
    return;
  }
  startDictation();
}
