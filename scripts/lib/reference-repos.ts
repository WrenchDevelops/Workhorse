export interface ReferenceRepo {
  readonly id: string;
  readonly prefix: string;
  readonly repository: string;
  readonly latestRef: string;
  readonly versionSourcePath: string;
  readonly packageVersionPath: ReadonlyArray<string>;
  readonly versionTagPrefix: string;
  /** When true, sync always uses `latestRef` (no package version pin). */
  readonly branchOnly?: boolean;
}

export const referenceRepos: ReadonlyArray<ReferenceRepo> = [
  {
    id: "effect-smol",
    prefix: ".repos/effect-smol",
    repository: "https://github.com/Effect-TS/effect-smol.git",
    latestRef: "main",
    versionSourcePath: "pnpm-workspace.yaml",
    packageVersionPath: ["catalog", "effect"],
    versionTagPrefix: "effect@",
  },
  {
    id: "alchemy-effect",
    prefix: ".repos/alchemy-effect",
    repository: "https://github.com/alchemy-run/alchemy-effect.git",
    latestRef: "main",
    versionSourcePath: "infra/relay/package.json",
    packageVersionPath: ["dependencies", "alchemy"],
    versionTagPrefix: "v",
  },
  {
    id: "openwhispr",
    prefix: ".repos/openwhispr",
    repository: "https://github.com/OpenWhispr/openwhispr.git",
    latestRef: "main",
    versionSourcePath: "package.json",
    packageVersionPath: ["version"],
    versionTagPrefix: "v",
    branchOnly: true,
  },
];
