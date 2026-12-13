"use strict";

const { spawn } = require("node:child_process");
const { join } = require("node:path");

function powershellPath() {
  const root = process.env.SystemRoot || "C:\\Windows";
  return join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

const scriptPath = join(__dirname, "speech-speak.ps1");

/** One installed voice name per line. Drops blanks and duplicates. */
function parseVoiceNames(stdout) {
  const names = [];
  const seen = new Set();
  for (const line of String(stdout || "").split(/\r?\n/)) {
    const name = line.trim();
    if (!name || name.length > 80) continue;
    if (!/^[\w .,'()+-]+$/i.test(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

function psArgs(extra) {
  return [
    "-NoProfile",
    "-WindowStyle", "Hidden",
    "-ExecutionPolicy", "Bypass",
    "-File", scriptPath,
    ...extra,
  ];
}

function listWindowsVoices({
  spawnImpl = spawn,
  platform = process.platform,
  execPath = powershellPath(),
} = {}) {
  if (platform !== "win32") return Promise.resolve([]);
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnImpl(execPath, psArgs(["-List"]), {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      resolve([]);
      return;
    }
    if (!child?.stdout) {
      resolve([]);
      return;
    }
    let out = "";
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* already exited */ }
    }, 8000);
    if (typeof child.stdout.setEncoding === "function") child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { out += chunk; });
    const finish = () => {
      clearTimeout(timer);
      resolve(parseVoiceNames(out));
    };
    if (typeof child.on === "function") {
      child.on("error", finish);
      child.on("exit", finish);
    } else finish();
  });
}

/**
 * Speak `text` with a Windows voice. The utterance is stdin, not a script string.
 * Returns a handle the panel can cancel when the user hangs up or the agent is interrupted.
 */
function speakWindows(text, voice, {
  spawnImpl = spawn,
  platform = process.platform,
  execPath = powershellPath(),
} = {}) {
  const spoken = String(text || "").slice(0, 4000);
  const selected = String(voice || "").slice(0, 80);
  if (!spoken.trim() || platform !== "win32") {
    return { done: Promise.resolve(false), stop() {} };
  }
  let child;
  const done = new Promise((resolve) => {
    try {
      child = spawnImpl(execPath, psArgs(["-Voice", selected]), {
        windowsHide: true,
        stdio: ["pipe", "ignore", "ignore"],
      });
    } catch {
      resolve(false);
      return;
    }
    if (!child) {
      resolve(false);
      return;
    }
    const finish = (code) => resolve(code === 0);
    if (typeof child.on === "function") {
      child.on("error", () => resolve(false));
      child.on("exit", finish);
    } else resolve(false);
    try {
      child.stdin.write(spoken);
      child.stdin.end();
    } catch {
      resolve(false);
    }
  });
  return {
    done,
    stop() {
      try { child?.kill(); } catch { /* already exited */ }
    },
  };
}

module.exports = { parseVoiceNames, listWindowsVoices, speakWindows, powershellPath, psArgs };
