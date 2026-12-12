#!/usr/bin/env node
// Safely add Yoo's MCP server (and the optional call rule) to Cursor.
// - Merges into an existing mcp.json; never clobbers other servers.
// - Backs up any file it changes. Supports --dry-run to preview only.
//
// Usage:
//   node scripts/install-cursor.mjs                 # merge into ~/.cursor/mcp.json (global)
//   node scripts/install-cursor.mjs --project .     # write .cursor/mcp.json + rule in a project
//   node scripts/install-cursor.mjs --dry-run       # print changes, write nothing
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mcpEntry = join(repoRoot, "apps", "mcp", "dist", "index.js");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run") || args.includes("--print");
const projectFlag = args.indexOf("--project");
const projectDir = projectFlag >= 0 ? resolve(args[projectFlag + 1] ?? ".") : null;

function fail(message) {
  console.error(`Yoo: ${message}`);
  process.exit(1);
}

if (!existsSync(mcpEntry)) {
  fail(`${mcpEntry} is missing. Run "pnpm build" first, then re-run this installer.`);
}

// For a project config, a workspace-relative path keeps it portable; globally use an absolute one.
// YOO_MCP_REV: Cursor reuses a cached tool list unless the server entry changes. Bumping this
// env var forces a live reconnect without a manual "MCP: Reload Servers" click (forum-confirmed).
function serverFor(relativeTo) {
  const path = relativeTo ? relativePosix(relativeTo, mcpEntry) : mcpEntry.split("\\").join("/");
  return {
    command: "node",
    args: [path],
    env: { YOO_MCP_REV: String(Date.now()) },
  };
}
function relativePosix(from, to) {
  const a = from.split(/[\\/]/).filter(Boolean);
  const b = to.split(/[\\/]/).filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const up = Array(a.length - i).fill("..");
  const rel = [...up, ...b.slice(i)].join("/");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

function mergeMcp(file, relativeTo) {
  let config = {};
  if (existsSync(file)) {
    const raw = readFileSync(file, "utf8").trim();
    if (raw) {
      try { config = JSON.parse(raw); }
      catch { fail(`${file} is not valid JSON. Fix or remove it, then re-run.`); }
    }
  }
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    fail(`${file} is not a JSON object.`);
  }
  config.mcpServers = config.mcpServers && typeof config.mcpServers === "object" ? config.mcpServers : {};
  const others = Object.keys(config.mcpServers).filter(name => name !== "yoo");
  config.mcpServers.yoo = serverFor(relativeTo);
  return { config, others };
}

function writeFileSafely(file, contents) {
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) {
    const backup = `${file}.yoo-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    if (!dryRun) copyFileSync(file, backup);
    console.log(`  backup  ${dryRun ? "(dry-run) " : ""}${backup}`);
  }
  if (!dryRun) writeFileSync(file, contents);
  console.log(`  ${dryRun ? "would write" : "wrote"}    ${file}`);
}

const targetMcp = projectDir ? join(projectDir, ".cursor", "mcp.json") : join(homedir(), ".cursor", "mcp.json");
const { config, others } = mergeMcp(targetMcp, projectDir);
const contents = JSON.stringify(config, null, 2) + "\n";

console.log(`Yoo → Cursor${dryRun ? " (dry-run, no files written)" : ""}`);
console.log(`  target  ${projectDir ? "project" : "global"} mcp.json`);
if (others.length) console.log(`  keeping other servers: ${others.join(", ")}`);
writeFileSafely(targetMcp, contents);

if (projectDir) {
  const ruleSource = join(repoRoot, ".cursor", "rules", "yoo-call.mdc");
  const ruleTarget = join(projectDir, ".cursor", "rules", "yoo-call.mdc");
  if (existsSync(ruleSource) && resolve(ruleSource) !== resolve(ruleTarget)) {
    writeFileSafely(ruleTarget, readFileSync(ruleSource, "utf8"));
  }
}

console.log("");
console.log(dryRun
  ? "Dry run complete. Re-run without --dry-run to apply."
  : "Done. mcp.json written with a fresh YOO_MCP_REV (Cursor should reconnect tools without a UI click).");
if (!projectDir) {
  console.log("Tip: use --project <dir> to drop a committed .cursor/mcp.json and rule into a repo instead.");
  console.log("Tip: pnpm yoo:bootstrap-cursor also copies the call rule and checks the runtime.");
  console.log("Tip: if tools stay stale, bump mcpServers.yoo.env.YOO_MCP_REV in mcp.json again — do not ask the user to click Reload.");
}
