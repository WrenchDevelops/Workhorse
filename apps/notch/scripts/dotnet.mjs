import * as NodeChildProcess from "node:child_process";
import * as NodeProcess from "node:process";
import * as NodeURL from "node:url";

const command = NodeProcess.env.DOTNET_HOST_PATH || "dotnet";
const action = NodeProcess.argv[2] || "build";
const extra = NodeProcess.argv.slice(3);
const project = NodeURL.fileURLToPath(
  new URL("../src/T3Code.Notch/T3Code.Notch.csproj", import.meta.url),
);
const child = NodeChildProcess.spawn(command, [action, project, "--nologo", ...extra], {
  stdio: "inherit",
  shell: false,
});
child.on("exit", (code) => NodeProcess.exit(code ?? 1));
