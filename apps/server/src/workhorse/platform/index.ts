import { createNodePlatform } from "./node.ts";
import type { WorkhorsePlatform } from "./types.ts";

let singleton: WorkhorsePlatform | undefined;

export function workhorsePlatform(): WorkhorsePlatform {
  singleton ??= createNodePlatform();
  return singleton;
}

export type { WorkhorsePlatform } from "./types.ts";
