"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { parseVoiceNames, listWindowsVoices, speakWindows, powershellPath } = require("../voices");

test("voice names are trimmed, unique, and reject junk", () => {
  assert.deepEqual(parseVoiceNames(" Microsoft David\r\n\r\nMicrosoft Zira\nMicrosoft David\n"), [
    "Microsoft David",
    "Microsoft Zira",
  ]);
  assert.deepEqual(parseVoiceNames("ok\n<script>\n"), ["ok"]);
});

test("windows voice list and speech use the script file, and speech text stays on stdin", async () => {
  const { EventEmitter } = require("node:events");
  let listed;
  const list = await listWindowsVoices({
    platform: "win32",
    execPath: "powershell.exe",
    spawnImpl: (exe, args) => {
      listed = { exe, args };
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.kill = () => {};
      child.stdout.setEncoding = () => {};
      queueMicrotask(() => {
        child.stdout.emit("data", "Microsoft David\n");
        child.emit("exit", 0);
      });
      return child;
    },
  });
  assert.deepEqual(list, ["Microsoft David"]);
  assert.equal(listed.exe, "powershell.exe");
  assert.ok(listed.args.includes("-File"));
  assert.ok(listed.args.includes("-List"));
  assert.equal(listed.args.some((arg) => String(arg).includes("David")), false);

  let spoken;
  const handle = speakWindows("Hello \"there\"", "Microsoft Zira", {
    platform: "win32",
    execPath: "powershell.exe",
    spawnImpl: (exe, args) => {
      const child = new EventEmitter();
      child.stdin = { chunks: [], write(chunk) { this.chunks.push(chunk); }, end() { child.emit("exit", 0); } };
      child.kill = () => { child.killed = true; };
      spoken = { exe, args, stdin: child.stdin };
      return child;
    },
  });
  assert.equal(await handle.done, true);
  assert.deepEqual(spoken.stdin.chunks, ["Hello \"there\""]);
  assert.ok(spoken.args.includes("-Voice"));
  assert.ok(spoken.args.includes("Microsoft Zira"));
  assert.equal(spoken.args.includes("Hello \"there\""), false);
});

test("windows speech script parses", () => {
  if (process.platform !== "win32") return;
  const script = join(__dirname, "..", "speech-speak.ps1");
  const command = `$e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${script.replace(/'/g, "''")}', [ref]$null, [ref]$e); if ($e) { $e | ForEach-Object { $_.ToString() }; exit 1 }`;
  const result = spawnSync(powershellPath(), ["-NoProfile", "-Command", command], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
