import {
  AuthOrchestrationReadScope,
  EnvironmentId,
  PRIMARY_LOCAL_ENVIRONMENT_ID,
  type NotchStreamFrame,
  type OrchestrationEvent,
} from "@t3tools/contracts";
import { projectNotchSnapshot } from "@t3tools/shared/notchProjection";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
} from "effect/unstable/http";

import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import {
  failEnvironmentAuthInvalid,
  failEnvironmentInternal,
  failEnvironmentScopeRequired,
} from "./auth/http.ts";
import * as SessionStore from "./auth/SessionStore.ts";
import * as OrchestrationEngine from "./orchestration/Services/OrchestrationEngine.ts";
import * as ProjectionSnapshotQuery from "./orchestration/Services/ProjectionSnapshotQuery.ts";
import { shouldPublishAgentAwarenessEvent } from "./relay/AgentAwarenessRelay.ts";

export function shouldRefreshNotchProjection(event: OrchestrationEvent): boolean {
  return shouldPublishAgentAwarenessEvent(event);
}

export const notchWebsocketRouteLayer = Layer.unwrap(
  Effect.gen(function* () {
    const snapshotQuery = yield* ProjectionSnapshotQuery.ProjectionSnapshotQuery;
    const orchestrationEngine = yield* OrchestrationEngine.OrchestrationEngineService;

    const loadSnapshot = snapshotQuery.getShellSnapshot().pipe(
      Effect.map((snapshot) =>
        projectNotchSnapshot({
          environmentId: EnvironmentId.make(PRIMARY_LOCAL_ENVIRONMENT_ID),
          snapshot,
        }),
      ),
    );

    return HttpRouter.add(
      "GET",
      "/api/notch/ws",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
        const sessions = yield* SessionStore.SessionStore;
        const session = yield* serverAuth.authenticateWebSocketUpgrade(request).pipe(
          Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
            failEnvironmentAuthInvalid(EnvironmentAuth.serverAuthCredentialReason(error)),
          ),
          Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
            failEnvironmentInternal("internal_error", error),
          ),
        );
        if (!session.scopes.includes(AuthOrchestrationReadScope)) {
          return yield* failEnvironmentScopeRequired(AuthOrchestrationReadScope);
        }

        const socket = yield* request.upgrade;
        const writer = yield* socket.writer;
        const snapshots = Stream.concat(
          Stream.fromEffect(loadSnapshot),
          orchestrationEngine.streamDomainEvents.pipe(
            Stream.filter(shouldRefreshNotchProjection),
            Stream.mapEffect(() => loadSnapshot),
          ),
        );
        const sendSnapshots = snapshots.pipe(
          Stream.runForEach((snapshot) => {
            const frame = { type: "snapshot", snapshot } satisfies NotchStreamFrame;
            return writer(JSON.stringify(frame));
          }),
          Effect.catchCause((cause) =>
            Effect.logDebug("notch websocket projection stream closed", { cause }),
          ),
        );

        return yield* Effect.acquireUseRelease(
          sessions.markConnected(session.sessionId),
          () =>
            socket.runString(() => undefined, {
              onOpen: Effect.forkDetach(sendSnapshots).pipe(Effect.asVoid),
            }),
          () => sessions.markDisconnected(session.sessionId),
        ).pipe(Effect.as(HttpServerResponse.empty()));
      }).pipe(
        Effect.catchTags({
          EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
          EnvironmentInternalError: HttpServerRespondable.toResponse,
          EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
        }),
      ),
    );
  }),
);
