"use strict";

/**
 * Registers Yoo's bundled MCP server in the IDE's user-level MCP config so the agent
 * chat (Copilot, Cursor) discovers yoo_* tools without any manual setup. Runs on
 * activation; merges only the "yoo" key, backs up before writing, never clobbers
 * other servers. The server runs through the editor's own Electron binary as Node
 * (ELECTRON_RUN_AS_NODE=1), so users need no Node.js install.
 */
const { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { dirname, join } = require("node:path");

/** User-level MCP config location and top-level key, per IDE flavor. */
function mcpTarget(appName, env, home, platform = process.platform) {
  const name = String(appName || "");
  if (/cursor/i.test(name)) {
    return { file: join(home, ".cursor", "mcp.json"), key: "mcpServers" };
  }
  const insiders = /insiders/i.test(name);
  if (platform === "win32") {
    const appData = env.APPDATA || join(home, "AppData", "Roaming");
    return { file: join(appData, insiders ? "Code - Insiders" : "Code", "User", "mcp.json"), key: "servers" };
  }
  if (platform === "darwin") {
    return {
      file: join(home, "Library", "Application Support", insiders ? "Code - Insiders" : "Code", "User", "mcp.json"),
      key: "servers",
    };
  }
  const configHome = env.XDG_CONFIG_HOME || join(home, ".config");
  return { file: join(configHome, insiders ? "Code - Insiders" : "Code", "User", "mcp.json"), key: "servers" };
}

/** Bundled single-file server inside the VSIX; repo dist when running from a checkout. */
function serverScript(extensionPath) {
  const candidates = [
    join(extensionPath, "mcp", "dist", "index.mjs"),
    join(extensionPath, "mcp", "dist", "index.js"),
    join(extensionPath, "..", "mcp", "dist", "index.js"),
  ];
  return candidates.find(existsSync) || null;
}

function serverEntry(script) {
  return {
    type: "stdio",
    command: process.execPath,
    args: [script],
    env: { ELECTRON_RUN_AS_NODE: "1" },
  };
}

function sameEntry(a, b) {
  return Boolean(a && b) && a.command === b.command &&
    JSON.stringify(a.args) === JSON.stringify(b.args) &&
    (a.env?.ELECTRON_RUN_AS_NODE === b.env?.ELECTRON_RUN_AS_NODE) &&
    (!a.type || a.type === b.type);
}

/**
 * Merge the yoo server into existing config content. Returns { json, changed }.
 * Throws on corrupt JSON so the caller can back up and start fresh.
 */
function mergeConfig(raw, key, entry) {
  const text = (raw || "").trim();
  const json = text ? JSON.parse(text) : {};
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new Error("mcp.json root is not an object");
  }
  const servers = typeof json[key] === "object" && json[key] !== null ? json[key] : {};
  const changed = !sameEntry(servers.yoo, entry);
  if (changed) json[key] = { ...servers, yoo: entry };
  return { json, changed };
}

/** Best-effort registration. Never throws into extension activation. */
function ensureMcpRegistered(context, vscode, io = {}) {
  try {
    const fs = {
      existsSync, mkdirSync, readFileSync, renameSync, writeFileSync,
      ...io,
    };
    const home = typeof io.homedir === "function" ? io.homedir() : homedir();
    const { file, key } = mcpTarget(vscode?.env?.appName, process.env, home);
    const script = serverScript(context.extensionPath);
    if (!script) return { registered: false, reason: "no_server" };
    const entry = serverEntry(script);

    let raw = "";
    if (fs.existsSync(file)) raw = fs.readFileSync(file, "utf8");
    let parsed;
    try {
      parsed = mergeConfig(raw, key, entry);
    } catch {
      if (raw.trim()) {
        const backup = `${file}.yoo-backup-${Date.now()}`;
        fs.writeFileSync(backup, raw);
      }
      parsed = mergeConfig("", key, entry);
    }
    if (!parsed.changed) return { registered: true, changed: false, file };
    fs.mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.yoo-tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(parsed.json, null, 2)}\n`);
    fs.renameSync(tmp, file);
    return { registered: true, changed: true, file };
  } catch {
    return { registered: false, reason: "error" };
  }
}

module.exports = { ensureMcpRegistered, mcpTarget, serverScript, serverEntry, mergeConfig };
