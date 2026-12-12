import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomInt } from "node:crypto";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

export async function runtime(t) {
  const port = randomInt(30000, 49000);
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, YOO_RUNTIME_PORT: String(port) };
  const child = spawn(process.execPath, [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    { env, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => { child.kill(); });
  const running = await Promise.race([
    once(child.stdout, "data").then(([data]) => data.toString().includes(base)),
    once(child, "exit").then(() => false),
  ]);
  if (!running) throw new Error("Test runtime failed to start");
  return { base, port, socket: (origin = base) => new WebSocket(`${base}/ws`, { origin }) };
}
