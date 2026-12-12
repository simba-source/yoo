import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import spawn from "cross-spawn";

const extension = fileURLToPath(new URL("../apps/vscode", import.meta.url));
const root = fileURLToPath(new URL("..", import.meta.url));
// One-shot marker so the extension focuses the Call sidebar without a click.
writeFileSync(join(extension, ".yoo-auto-open"), `${Date.now()}\n`);
const args = ["--new-window", `--extensionDevelopmentPath=${extension}`, root];

/** Prefer Cursor when available; fall back to desktop VS Code `code`. */
function launch(command) {
  const child = spawn(command, args, {
    stdio: "inherit",
    env: { ...process.env, YOO_AUTO_OPEN: "1" },
  });
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", code => resolve(code ?? 1));
  });
}

try {
  process.exitCode = await launch("cursor");
} catch {
  try {
    process.exitCode = await launch("code");
  } catch {
    console.error("Add the Cursor or VS Code CLI (`cursor` / `code`) to PATH, then re-run via pnpm yoo:install (agents) or pnpm host.");
    process.exitCode = 1;
  }
}
