import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomInt } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

export async function runtime(t, extraEnv = {}) {
  const port = randomInt(30000, 49000);
  const base = `http://127.0.0.1:${port}`;
  // Tests never write transcripts or token files into a real home directory.
  const data = mkdtempSync(join(tmpdir(), "yoo-test-"));
  const env = { ...process.env, YOO_RUNTIME_PORT: String(port), YOO_DATA_DIR: data, ...extraEnv };
  const child = spawn(process.execPath, [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    { env, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => { child.kill(); });
  const running = await Promise.race([
    once(child.stdout, "data").then(([data]) => data.toString().includes(base)),
    once(child, "exit").then(() => false),
  ]);
  if (!running) throw new Error("Test runtime failed to start");
  return { base, port, data, socket: (origin = base) => new WebSocket(`${base}/ws`, { origin }) };
}
