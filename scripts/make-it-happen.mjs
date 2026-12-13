#!/usr/bin/env node
/**
 * Zero-touch Yoo bring-up for coding agents.
 * Builds (if needed), writes Cursor MCP + call rule, links the VS Code extension
 * into Cursor's extensions dir, starts the local runtime, and opens an IDE host
 * with the Yoo sidebar auto-focused when possible.
 *
 * Usage (from repo root):
 *   pnpm yoo:install
 *   node scripts/make-it-happen.mjs
 *   node scripts/make-it-happen.mjs --dry-run
 *   node scripts/make-it-happen.mjs --no-host
 *   node scripts/make-it-happen.mjs --project .
 */
import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mcpDist = join(root, "apps", "mcp", "dist", "index.js");
const runtimeDist = join(root, "apps", "runtime", "dist", "index.js");
const extensionDir = join(root, "apps", "vscode");
const extensionPkg = join(extensionDir, "package.json");

const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const noHost = args.includes("--no-host");
const noRuntime = args.includes("--no-runtime");
const projectFlag = args.indexOf("--project");
const projectDir = projectFlag >= 0 ? resolve(args[projectFlag + 1] ?? ".") : null;

function log(message) {
  console.log(`Yoo: ${message}`);
}

function run(command, commandArgs, opts = {}) {
  return new Promise((resolvePromise, reject) => {
    // shell:true only for bare commands like `pnpm` on Windows PATH; never for
    // absolute node.exe paths (spaces in "Program Files" break cmd parsing).
    const useShell = ["pnpm", "npm", "npx", "cursor", "code"].includes(command);
    const child = spawn(command, commandArgs, {
      cwd: root,
      stdio: "inherit",
      shell: useShell,
      env: { ...process.env, ...opts.env },
      ...opts,
    });
    child.on("error", reject);
    child.on("exit", code => (code === 0 ? resolvePromise() : reject(new Error(`${command} exited ${code}`))));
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

async function healthOk() {
  try {
    const res = await fetch("http://127.0.0.1:7420/health", {
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return false;
    const body = await res.json();
    return body?.protocol === 2;
  } catch {
    return false;
  }
}

const IDES = [
  { command: "cursor", name: "Cursor", extensionsDir: join(homedir(), ".cursor", "extensions") },
  { command: "code", name: "VS Code", extensionsDir: join(homedir(), ".vscode", "extensions") },
  { command: "code-insiders", name: "VS Code Insiders", extensionsDir: join(homedir(), ".vscode-insiders", "extensions") },
];

function extensionId() {
  const pkg = JSON.parse(readFileSync(extensionPkg, "utf8"));
  return {
    pkg,
    folderName: `${pkg.publisher}.${pkg.name}-${pkg.version}`,
    marketplaceId: `${pkg.publisher}.${pkg.name}`,
  };
}

function extensionLinkPath(ide) {
  return join((ide ?? IDES[0]).extensionsDir, extensionId().folderName);
}

function commandExists(command) {
  return new Promise(resolvePromise => {
    const probe = spawn(command, ["--version"], { shell: true, stdio: "ignore" });
    probe.on("error", () => resolvePromise(false));
    probe.on("exit", c => resolvePromise(c === 0));
  });
}

/** Every installed IDE CLI (cursor, code, code-insiders), in preference order. */
async function whichIdes() {
  const found = [];
  for (const ide of IDES) {
    if (await commandExists(ide.command)) found.push(ide);
  }
  return found;
}

function linkExtensionInto(ide) {
  const link = extensionLinkPath(ide);
  mkdirSync(dirname(link), { recursive: true });
  if (existsSync(link)) {
    const stat = lstatSync(link);
    if (stat.isSymbolicLink() || stat.isDirectory()) {
      if (dry) {
        log(`would refresh extension link → ${link}`);
        return link;
      }
      rmSync(link, { recursive: true, force: true });
    }
  }
  if (dry) {
    log(`would link extension ${extensionDir} → ${link}`);
    return link;
  }
  // Junction on Windows needs no admin; dir symlink elsewhere.
  symlinkSync(extensionDir, link, process.platform === "win32" ? "junction" : "dir");
  log(`extension linked → ${link} (${ide.name})`);
  return link;
}

/** Link the extension into every IDE the CLI could not handle. */
function linkExtensionFallback(ides = []) {
  const targets = ides.length ? ides : IDES;
  let first = "";
  for (const ide of targets) {
    const link = linkExtensionInto(ide);
    if (!first) first = link;
  }
  return first;
}

async function installExtension() {
  const { marketplaceId } = extensionId();
  const vsix = join(root, "apps", "vscode", "yoo-vscode.vsix");
  if (dry) {
    log(`would package + install the VSIX into every detected IDE (or link) → ${marketplaceId}`);
    return extensionLinkPath();
  }

  // Prefer a real VSIX install so `--list-extensions` sees yoo-local.yoo-vscode.
  // Try every installed IDE (cursor, code, code-insiders) — a VS Code-only machine
  // must still get the extension even when `code` is not on PATH.
  let packaged = false;
  try {
    await run("npx", [
      "--yes",
      "@vscode/vsce",
      "package",
      "--no-dependencies",
      "--allow-missing-repository",
      "-o",
      vsix,
    ], { cwd: extensionDir });
    packaged = true;
  } catch (err) {
    log(`VSIX packaging skipped (${err instanceof Error ? err.message : err}); linking instead`);
  }
  if (packaged) {
    const ides = await whichIdes();
    let installed = false;
    for (const ide of ides) {
      try {
        await run(ide.command, ["--install-extension", vsix, "--force"]);
        log(`extension installed via VSIX → ${marketplaceId} (${ide.name})`);
        installed = true;
      } catch (err) {
        log(`VSIX install into ${ide.name} failed (${err instanceof Error ? err.message : err})`);
      }
    }
    try { rmSync(vsix, { force: true }); } catch { /* optional cleanup */ }
    if (installed) return extensionLinkPath(ides[0]);
    if (!ides.length) log("no IDE CLI on PATH — falling back to extension links");
  }
  return linkExtensionFallback();
}

async function refreshMcpCli() {
  // install-cursor.mjs already bumps YOO_MCP_REV in mcp.json — that is the reliable
  // force-reconnect signal for a running Cursor (no UI Reload click). cursor --add-mcp
  // strips quotes via cursor.cmd on Windows, so never use it there.
  if (process.platform === "win32") {
    log("MCP reconnect signal: YOO_MCP_REV in mcp.json (skip broken cursor --add-mcp on Windows)");
    return;
  }
  if (dry) {
    log("would refresh MCP via cursor --add-mcp");
    return;
  }
  const ide = await whichIde();
  if (ide !== "cursor") return;
  const mcpPath = mcpDist.split("\\").join("/");
  const payload = JSON.stringify({
    name: "yoo",
    command: "node",
    args: [mcpPath],
    env: { YOO_MCP_REV: String(Date.now()) },
  });
  try {
    await new Promise((resolvePromise, reject) => {
      const child = spawn("cursor", ["--add-mcp", payload], {
        cwd: root,
        stdio: "inherit",
        shell: false,
        windowsHide: true,
      });
      child.on("error", reject);
      child.on("exit", code => (code === 0 ? resolvePromise() : reject(new Error(`cursor --add-mcp exited ${code}`))));
    });
    log("MCP refreshed via cursor --add-mcp");
  } catch {
    log("cursor --add-mcp unavailable; mcp.json YOO_MCP_REV already written");
  }
}

function copyCallRule() {
  const src = join(root, ".cursor", "rules", "yoo-call.mdc");
  if (!existsSync(src)) return;
  const targets = [join(homedir(), ".cursor", "rules", "yoo-call.mdc")];
  if (projectDir) targets.push(join(projectDir, ".cursor", "rules", "yoo-call.mdc"));
  for (const dst of targets) {
    if (dry) {
      log(`would copy rule → ${dst}`);
      continue;
    }
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    log(`rule → ${dst}`);
  }
}

function writeAutoOpenMarker() {
  // Sidecar flag the extension reads so Extension Development Host / linked
  // installs can focus the sidebar without a human clicking the activity bar.
  const marker = join(extensionDir, ".yoo-auto-open");
  if (dry) {
    log(`would write ${marker}`);
    return;
  }
  writeFileSync(marker, `${Date.now()}\n`);
}

async function ensureBuild() {
  if (existsSync(mcpDist) && existsSync(runtimeDist) && existsSync(extensionPkg)) {
    log("build already present");
    return;
  }
  if (dry) {
    log("would run: pnpm install --frozen-lockfile && pnpm build");
    return;
  }
  log("installing + building…");
  await run("pnpm", ["install", "--frozen-lockfile"]);
  await run("pnpm", ["build"]);
}

async function ensureRuntime() {
  if (await healthOk()) {
    log("runtime healthy on http://127.0.0.1:7420 (protocol 2)");
    return { started: false, healthy: true };
  }
  if (noRuntime) {
    log("runtime not running; --no-runtime set, skipping start");
    return { started: false, healthy: false };
  }
  const free = await portFree(7420);
  if (!free) {
    log("port 7420 busy but /health failed — fix the existing process, then re-run");
    return { started: false, healthy: false };
  }
  if (dry) {
    log("would start the local runtime on 127.0.0.1:7420");
    return { started: false, healthy: false };
  }
  log("starting runtime…");
  const child = spawn(process.execPath, [runtimeDist], {
    cwd: root,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  const pid = child.pid;
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 250));
    if (await healthOk()) {
      log(`runtime started pid=${pid} http://127.0.0.1:7420`);
      return { started: true, healthy: true, pid };
    }
  }
  log(`runtime pid=${pid} started but health not ready yet`);
  return { started: true, healthy: false, pid };
}

async function installMcp() {
  const installArgs = [join(root, "scripts", "install-cursor.mjs")];
  if (dry) installArgs.push("--dry-run");
  if (projectDir) installArgs.push("--project", projectDir);
  await run(process.execPath, installArgs);
}

function whichIde() {
  // Prefer Cursor; fall back to VS Code `code`, then Insiders.
  return whichIdes().then(ides => ides[0]?.command ?? null);
}

async function launchHost() {
  if (noHost) {
    log("skipping IDE host (--no-host)");
    return null;
  }
  if (dry) {
    log("would launch: cursor/code --new-window --extensionDevelopmentPath=apps/vscode <repo>");
    return null;
  }
  writeAutoOpenMarker();
  const ide = await whichIde();
  if (!ide) {
    log("no cursor/code CLI on PATH — skipping IDE host launch");
    return null;
  }
  const hostArgs = [
    "--new-window",
    `--extensionDevelopmentPath=${extensionDir}`,
    root,
  ];
  log(`launching ${ide} Extension Development Host with Yoo sidebar…`);
  const child = spawn(ide, hostArgs, {
    cwd: root,
    detached: true,
    stdio: "ignore",
    shell: process.platform === "win32",
    env: { ...process.env, YOO_AUTO_OPEN: "1" },
    windowsHide: false,
  });
  child.unref();
  // A missing or failing CLI must degrade to the printed fallback, never crash.
  return await new Promise(resolvePromise => {
    child.once("error", error => {
      log(`could not start ${ide}: ${error.code ?? error.message}`);
      resolvePromise(null);
    });
    child.once("spawn", () => {
      log(`IDE host spawned pid=${child.pid} (YOO_AUTO_OPEN=1)`);
      resolvePromise({ ide, pid: child.pid });
    });
  });
}

async function main() {
  console.log("Yoo make-it-happen");
  console.log(`  root  ${root}`);
  if (dry) console.log("  mode  dry-run");

  await ensureBuild();
  await installMcp();
  await refreshMcpCli();
  copyCallRule();
  const link = await installExtension();
  const runtime = await ensureRuntime();
  const host = await launchHost();

  console.log("");
  console.log("Status");
  console.log(`  runtime   ${runtime.healthy ? "ok" : "not healthy"} http://127.0.0.1:7420`);
  if (runtime.pid) console.log(`  runtimePid ${runtime.pid}`);
  console.log(`  mcp       ${projectDir ? join(projectDir, ".cursor", "mcp.json") : join(homedir(), ".cursor", "mcp.json")}`);
  console.log(`  extension ${link}`);
  if (host?.pid) console.log(`  hostPid   ${host.pid} (${host.ide})`);
  console.log("");
  console.log("Agents: call yoo_connect with Yoo Call open (no pairing code).");
  console.log("Product face is Yoo: Call to Agent (editor column beside the agent chat) — not the browser page on :7420.");
  console.log("If MCP tools stay offline: bump YOO_MCP_REV in mcp.json (install already did once) — never ask the user to click Reload.");
  if (!host && !noHost && !dry) {
    console.log("Could not launch IDE CLI. Extension is linked; reload Cursor window to pick it up.");
  }
}

main().catch(err => {
  console.error(`Yoo make-it-happen failed: ${err.message}`);
  process.exit(1);
});
