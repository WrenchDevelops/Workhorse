import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";
import { HostProcessEnvironment } from "@t3tools/shared/hostProcess";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronApp from "../electron/ElectronApp.ts";

export class DesktopNotchLaunchError extends Schema.TaggedErrorClass<DesktopNotchLaunchError>()(
  "DesktopNotchLaunchError",
  { executablePath: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Failed to launch Agent Notch from "${this.executablePath}".`;
  }
}

export class DesktopNotch extends Context.Service<
  DesktopNotch,
  {
    readonly enabled: boolean;
    readonly start: (input: {
      readonly httpBaseUrl: URL;
      readonly bearerToken: string;
      readonly desktopScheme: string;
    }) => Effect.Effect<void, DesktopNotchLaunchError>;
  }
>()("@t3tools/desktop/notch/DesktopNotch") {}

export const layer = Layer.effect(
  DesktopNotch,
  Effect.gen(function* () {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const electronApp = yield* ElectronApp.ElectronApp;
    const fileSystem = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const hostEnvironment = yield* HostProcessEnvironment;
    const childRef = yield* Ref.make<Option.Option<ChildProcessSpawner.ChildProcessHandle>>(
      Option.none(),
    );
    const childScope = yield* Scope.make();
    yield* electronApp
      .on("before-quit", () => {
        Effect.runFork(Scope.close(childScope, Exit.void));
      })
      .pipe(Effect.provideService(Scope.Scope, childScope));
    const enabled = environment.platform === "win32" && hostEnvironment.T3_NOTCH_ENABLED === "true";

    const resolveExecutable = Effect.gen(function* () {
      const candidates = environment.isPackaged
        ? [environment.path.join(environment.resourcesPath, "notch", "T3Code.Notch.exe")]
        : [
            environment.path.join(
              environment.rootDir,
              "apps/notch/src/T3Code.Notch/bin/Debug/net9.0-windows10.0.19041.0/win-x64/T3Code.Notch.exe",
            ),
            environment.path.join(
              environment.rootDir,
              "apps/notch/src/T3Code.Notch/bin/x64/Debug/net9.0-windows10.0.19041.0/win-x64/T3Code.Notch.exe",
            ),
          ];
      for (const candidate of candidates) {
        if (yield* fileSystem.exists(candidate)) return Option.some(candidate);
      }
      return Option.none<string>();
    });

    const start: DesktopNotch["Service"]["start"] = Effect.fn("desktop.notch.start")(
      function* (input) {
        if (!enabled || Option.isSome(yield* Ref.get(childRef))) return;
        const executable = yield* resolveExecutable.pipe(
          Effect.mapError(
            (cause) => new DesktopNotchLaunchError({ executablePath: "unresolved", cause }),
          ),
        );
        if (Option.isNone(executable)) {
          yield* Effect.logWarning("Agent Notch is enabled but its native executable is missing", {
            expectedPackagePath: environment.isPackaged
              ? environment.path.join(environment.resourcesPath, "notch")
              : environment.path.join(environment.rootDir, "apps/notch/src/T3Code.Notch/bin"),
          });
          return;
        }

        const child = yield* spawner
          .spawn(
            ChildProcess.make(executable.value, [], {
              env: {
                ...hostEnvironment,
                T3_NOTCH_HTTP_BASE_URL: input.httpBaseUrl.href,
                T3_NOTCH_BEARER_TOKEN: input.bearerToken,
                T3_NOTCH_DESKTOP_SCHEME: input.desktopScheme,
              },
              stdin: "ignore",
              stdout: "ignore",
              stderr: "ignore",
            }),
          )
          .pipe(
            Effect.provideService(Scope.Scope, childScope),
            Effect.mapError(
              (cause) => new DesktopNotchLaunchError({ executablePath: executable.value, cause }),
            ),
          );
        yield* Ref.set(childRef, Option.some(child));
        yield* Effect.logInfo("Agent Notch launched as a T3 Code companion", { pid: child.pid });
      },
    );

    return DesktopNotch.of({ enabled, start });
  }),
);
