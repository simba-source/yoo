"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const {
  ensureMcpRegistered, mcpTarget, serverScript, serverEntry, mergeConfig,
} = require("../mcp-register");

const home = () => mkdtempSync(join(tmpdir(), "yoo-mcp-"));

test("mcpTarget picks the IDE's user config and key", () => {
  const h = home();
  assert.deepEqual(mcpTarget("Cursor", {}, h), { file: join(h, ".cursor", "mcp.json"), key: "mcpServers" });
  const win = mcpTarget("Visual Studio Code", { APPDATA: "C:\\AppData" }, h, "win32");
  assert.equal(win.file, join("C:\\AppData", "Code", "User", "mcp.json"));
  assert.equal(win.key, "servers");
  const insiders = mcpTarget("Visual Studio Code - Insiders", { APPDATA: "C:\\AppData" }, h, "win32");
  assert.equal(insiders.file, join("C:\\AppData", "Code - Insiders", "User", "mcp.json"));
});

test("serverScript prefers the bundled server, then the repo dist", () => {
  const root = mkdtempSync(join(tmpdir(), "yoo-ext-"));
  assert.equal(serverScript(root), null);
  const bundled = join(root, "mcp", "dist");
  require("node:fs").mkdirSync(bundled, { recursive: true });
  writeFileSync(join(bundled, "index.js"), "// bundle");
  assert.equal(serverScript(root), join(bundled, "index.js"));
});

test("serverEntry runs the editor binary as Node, no Node.js required", () => {
  const entry = serverEntry("/ext/mcp/dist/index.js");
  assert.equal(entry.command, process.execPath);
  assert.deepEqual(entry.args, ["/ext/mcp/dist/index.js"]);
  assert.equal(entry.env.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(entry.type, "stdio");
});

test("mergeConfig adds yoo without touching other servers", () => {
  const existing = JSON.stringify({ servers: { other: { command: "x" }, yoo: { command: "old" } } });
  const { json, changed } = mergeConfig(existing, "servers", serverEntry("/new/index.js"));
  assert.equal(changed, true);
  assert.equal(json.servers.other.command, "x");
  assert.equal(json.servers.yoo.args[0], "/new/index.js");
  const again = mergeConfig(JSON.stringify(json), "servers", json.servers.yoo);
  assert.equal(again.changed, false, "idempotent when already current");
});

test("mergeConfig rejects corrupt JSON so the caller backs up", () => {
  assert.throws(() => mergeConfig("{not json", "servers", serverEntry("/s.js")));
  assert.throws(() => mergeConfig('["array"]', "servers", serverEntry("/s.js")));
});

test("ensureMcpRegistered writes a merged config and backs up corrupt files", () => {
  const h = home();
  const ext = join(h, "ext");
  require("node:fs").mkdirSync(join(ext, "mcp", "dist"), { recursive: true });
  writeFileSync(join(ext, "mcp", "dist", "index.js"), "// bundle");
  const vscode = { env: { appName: "Cursor" } };

  const first = ensureMcpRegistered({ extensionPath: ext }, vscode, { homedir: () => h });
  assert.equal(first.registered, true);
  assert.equal(first.changed, true);
  const file = join(h, ".cursor", "mcp.json");
  const written = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(written.mcpServers.yoo.env.ELECTRON_RUN_AS_NODE, "1");

  // Second activation is a no-op.
  const second = ensureMcpRegistered({ extensionPath: ext }, vscode, { homedir: () => h });
  assert.equal(second.changed, false);

  // Corrupt config: backed up, yoo still registered.
  writeFileSync(file, "{oops");
  const third = ensureMcpRegistered({ extensionPath: ext }, vscode, { homedir: () => h });
  assert.equal(third.registered, true);
  const backups = readdirSync(join(h, ".cursor")).filter(name => name.includes("yoo-backup"));
  assert.equal(backups.length, 1);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).mcpServers.yoo.type, "stdio");
});

test("ensureMcpRegistered never throws, even without a server file", () => {
  const h = home();
  const result = ensureMcpRegistered(
    { extensionPath: join(h, "nowhere") },
    { env: { appName: "Visual Studio Code" } },
    { homedir: () => h },
  );
  assert.equal(result.registered, false);
  assert.equal(existsSync(join(h, ".cursor")), false, "no config written without a server");
});
