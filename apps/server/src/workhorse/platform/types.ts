export type PlatformKind = "windows" | "macos" | "linux";

export type ProcessResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
};

export interface WorkhorseFiles {
  readJson<T>(filePath: string, fallback: T): T;
  writeJsonAtomic(filePath: string, value: unknown): void;
}

export interface WorkhorseNotifications {
  notify(title: string, body: string): Promise<void>;
}

export interface WorkhorseCalendar {
  readonly available: boolean;
}

export interface WorkhorseProcesses {
  run(
    command: string,
    args: ReadonlyArray<string>,
    options: { cwd?: string; stdin?: string; signal?: AbortSignal },
  ): Promise<ProcessResult>;
}

export type WorkhorsePlatform = {
  kind: PlatformKind;
  files: WorkhorseFiles;
  notifications: WorkhorseNotifications;
  calendar: WorkhorseCalendar;
  processes: WorkhorseProcesses;
};
