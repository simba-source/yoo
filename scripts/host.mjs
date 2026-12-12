import { fileURLToPath } from "node:url";
import spawn from "cross-spawn";

const extension = fileURLToPath(new URL("../apps/vscode", import.meta.url));
const child = spawn("code", ["--new-window", `--extensionDevelopmentPath=${extension}`], { stdio: "inherit" });
child.on("error", () => {
  console.error("Add the desktop VS Code 'code' command to PATH, then retry pnpm host.");
  process.exitCode = 1;
});
child.on("exit", code => { process.exitCode = code ?? 1; });
