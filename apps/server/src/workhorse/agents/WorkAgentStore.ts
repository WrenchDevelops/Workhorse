import type { WorkhorseFiles } from "../platform/types.ts";
import type { WorkAgentState } from "./types.ts";

const INITIAL_STATE: WorkAgentState = {
  version: 1,
  runs: [],
  tasks: [],
  approvals: [],
  automations: [],
  settings: { defaultRuntime: "codex" },
};

export class WorkAgentStore {
  private state: WorkAgentState;
  private readonly filePath: string;
  private readonly files: WorkhorseFiles;

  constructor(filePath: string, files: WorkhorseFiles) {
    this.filePath = filePath;
    this.files = files;
    this.state = structuredClone(files.readJson(filePath, INITIAL_STATE));
  }

  snapshot(): WorkAgentState {
    return structuredClone(this.state);
  }

  update(mutator: (state: WorkAgentState) => void): WorkAgentState {
    mutator(this.state);
    this.files.writeJsonAtomic(this.filePath, this.state);
    return this.snapshot();
  }
}
