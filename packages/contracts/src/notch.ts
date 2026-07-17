import * as Schema from "effect/Schema";

import {
  EnvironmentId,
  IsoDateTime,
  NonNegativeInt,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

export const NotchSessionStatus = Schema.Literals([
  "starting",
  "thinking",
  "working",
  "running",
  "waiting",
  "needs_attention",
  "permission",
  "question",
  "completed",
  "failed",
]);
export type NotchSessionStatus = typeof NotchSessionStatus.Type;

export const NotchAttention = Schema.Struct({
  kind: Schema.Literals(["permission", "question", "failure"]),
  summary: TrimmedNonEmptyString,
});
export type NotchAttention = typeof NotchAttention.Type;

export const NotchSession = Schema.Struct({
  id: ThreadId,
  environmentId: EnvironmentId,
  provider: TrimmedNonEmptyString,
  model: Schema.optional(TrimmedNonEmptyString),
  projectName: Schema.optional(TrimmedNonEmptyString),
  title: TrimmedNonEmptyString,
  activityText: TrimmedNonEmptyString,
  status: NotchSessionStatus,
  startedAt: Schema.optional(IsoDateTime),
  updatedAt: IsoDateTime,
  completedAt: Schema.optional(IsoDateTime),
  unread: Schema.Boolean,
  attention: Schema.optional(NotchAttention),
  deepLink: TrimmedNonEmptyString,
});
export type NotchSession = typeof NotchSession.Type;

export const NotchSnapshot = Schema.Struct({
  version: Schema.Literal(1),
  sequence: NonNegativeInt,
  sessions: Schema.Array(NotchSession),
  updatedAt: IsoDateTime,
});
export type NotchSnapshot = typeof NotchSnapshot.Type;

export const NotchStreamFrame = Schema.Struct({
  type: Schema.Literal("snapshot"),
  snapshot: NotchSnapshot,
});
export type NotchStreamFrame = typeof NotchStreamFrame.Type;
