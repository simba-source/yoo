#!/usr/bin/env node
// One-shot: build (if needed) → install Cursor MCP + rule → print how to start a call.
// Aimed at coding agents that were asked to "add Yoo from GitHub" with zero hand-holding.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mcp = join(root, "apps", "mcp", "dist", "index.js");
const runtime = join(root, "apps", "runtime", "dist", "index.js");
const dry = process.argv.includes("--dry-run");

function run(command, args, opts = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: "inherit", shell: true, ...opts });
    child.on("error", reject);
    child.on("exit", code => code === 0 ? resolvePromise() : reject(new Error(`${command} exited ${code}`)));
  });
}

function portFree(port) {
  return new Promise(resolvePromise => {
    const server = createServer();
    server.once("error", () => resolvePromise(false));
    server.once("listening", () => server.close(() => resolvePromise(true)));
    server.listen(port, "127.0.0.1");
  });
}

async function main() {
  console.log("Yoo bootstrap for Cursor");
  if (!existsSync(mcp) || !existsSync(runtime)) {
    if (dry) {
      console.log("  would run: pnpm install --frozen-lockfile && pnpm build");
    } else {
      console.log("  building…");
      await run("pnpm", ["install", "--frozen-lockfile"]);
      await run("pnpm", ["build"]);
    }
  } else {
    console.log("  build already present");
  }

  const installArgs = [join(root, "scripts", "install-cursor.mjs")];
  if (dry) installArgs.push("--dry-run");
  await run(process.execPath, installArgs);

  // Also drop the call rule into the user's global Cursor rules.
  const ruleSrc = join(root, ".cursor", "rules", "yoo-call.mdc");
  const ruleDst = join(process.env.USERPROFILE || process.env.HOME || "", ".cursor", "rules", "yoo-call.mdc");
  if (ruleSrc && ruleDst && existsSync(ruleSrc)) {
    if (dry) {
      console.log(`  would copy rule → ${ruleDst}`);
    } else {
      const { mkdirSync, copyFileSync } = await import("node:fs");
      mkdirSync(dirname(ruleDst), { recursive: true });
      copyFileSync(ruleSrc, ruleDst);
      console.log(`  rule → ${ruleDst}`);
    }
  }

  const free = await portFree(7420);
  console.log("");
  console.log("Prefer the one-shot (agents must run this, not the user):");
  console.log("  pnpm yoo:install");
  console.log("  (= node scripts/make-it-happen.mjs — build, MCP, extension link, runtime, host)");
  if (free) {
    console.log("Runtime is not up yet; make-it-happen will start it.");
  } else {
    console.log("Runtime already listening on 127.0.0.1:7420.");
  }
  console.log("See AGENTS.md — never leave install commands as user instructions.");
}

main().catch(err => {
  console.error(`Yoo bootstrap failed: ${err.message}`);
  process.exit(1);
});
