"use strict";

const { spawn } = require("node:child_process");
const { join } = require("node:path");

function powershellPath() {
  const root = process.env.SystemRoot || "C:\\Windows";
  return join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/**
 * Windows speech recognizer in a hidden PowerShell process.
 * The Cursor webview iframe does not delegate microphone, and Electron has no
 * SpeechRecognition, so the extension host opens the default capture device.
 */
function startHostListen({
  spawnImpl = spawn,
  platform = process.platform,
  scriptPath = join(__dirname, "speech-host.ps1"),
  onFinal,
  onReady,
  onError,
} = {}) {
  let stopped = false;
  let reported = false;

  function fail(message) {
    if (stopped || reported) return;
    reported = true;
    onError?.(String(message || "Microphone is blocked.").slice(0, 300));
  }

  if (platform !== "win32") {
    queueMicrotask(() => fail("Speech recognition is not available in this panel."));
    return { stop() { stopped = true; } };
  }

  let child;
  try {
    child = spawnImpl(powershellPath(), [
      "-NoProfile",
      "-WindowStyle", "Hidden",
      "-ExecutionPolicy", "Bypass",
      "-File", scriptPath,
    ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    queueMicrotask(() => fail(error && error.message));
    return { stop() { stopped = true; } };
  }

  if (!child || !child.stdout) {
    queueMicrotask(() => fail("Could not start the microphone."));
    return { stop() { stopped = true; } };
  }

  let buf = "";
  let stderr = "";
  if (typeof child.stdout.setEncoding === "function") child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, "").trim();
      buf = buf.slice(nl + 1);
      if (!line || line[0] !== "{") continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (stopped) return;
      if (msg.type === "ready") onReady?.();
      else if (msg.type === "final" && typeof msg.text === "string" && msg.text.trim()) {
        onFinal?.(msg.text.trim().slice(0, 4000));
      } else if (msg.type === "error") fail(msg.message);
    }
  });
  if (child.stderr) {
    if (typeof child.stderr.setEncoding === "function") child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-500); });
  }
  if (typeof child.on === "function") {
    child.on("error", (error) => fail(error && error.message));
    child.on("exit", () => {
      if (stopped || reported) return;
      fail(stderr.trim() || "Microphone listener stopped.");
    });
  }

  return {
    stop() {
      stopped = true;
      try { child.kill(); } catch { /* already exited */ }
    },
  };
}

module.exports = { startHostListen, powershellPath };
