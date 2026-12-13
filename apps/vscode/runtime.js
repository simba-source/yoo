"use strict";

const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const { join } = require("node:path");
const http = require("node:http");

const HEALTH = "http://127.0.0.1:7420/health";

/** GET /health → protocol 2 means the local runtime is ready. */
function healthOk(request = http.request) {
  return new Promise(resolve => {
    const req = request(HEALTH, { method: "GET", agent: false, signal: AbortSignal.timeout(1500) }, async res => {
      let raw = "";
      res.setEncoding("utf8");
      for await (const chunk of res) raw += chunk;
      try {
        const body = raw ? JSON.parse(raw) : {};
        resolve(res.statusCode === 200 && body.protocol === 2);
      } catch {
        resolve(false);
      }
    });
    req.once("error", () => resolve(false));
    req.end();
  });
}

/** Resolve the runtime entry: monorepo sibling build, then the bundled copy in a VSIX. */
function findRuntimeEntry(extensionPath) {
  if (typeof extensionPath !== "string" || !extensionPath) return null;
  const candidates = [
    join(extensionPath, "..", "runtime", "dist", "index.js"),
    join(extensionPath, "runtime", "dist", "index.mjs"),
    join(extensionPath, "runtime", "dist", "index.js"),
  ];
  return candidates.find(existsSync) || null;
}

/**
 * Ensure the loopback runtime is up. Spawns a detached Node process when needed.
 * Never prints `pnpm start` — agents and the extension own bring-up.
 */
async function ensureRuntime(extensionPath, { request = http.request, spawnProc = spawn } = {}) {
  if (await healthOk(request)) return { started: false, healthy: true };
  const entry = findRuntimeEntry(extensionPath);
  if (!entry) {
    throw Object.assign(new Error("Yoo runtime is offline. Reinstall Yoo or reload the Extension Development Host."), {
      code: "runtime_missing",
    });
  }
  const repoRoot = join(entry, "..", "..", "..", "..");
  const child = spawnProc(process.execPath, [entry], {
    cwd: existsSync(join(repoRoot, "package.json")) ? repoRoot : join(entry, ".."),
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: {
      ...process.env,
      // Inside VS Code/Cursor, process.execPath is the editor's Electron binary;
      // this flag makes it run plain Node, so users need no Node.js install.
      ELECTRON_RUN_AS_NODE: "1",
    },
  });
  child.unref();
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 250));
    if (await healthOk(request)) return { started: true, healthy: true, pid: child.pid };
  }
  throw Object.assign(new Error("Yoo runtime is starting. Reopen the Call panel in a moment."), {
    code: "runtime_warming",
    pid: child.pid,
  });
}

module.exports = { ensureRuntime, findRuntimeEntry, healthOk };
