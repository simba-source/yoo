import { homedir } from "node:os";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

/** Local-only data directory (transcripts, runtime token). Never synced or uploaded. */
export function dataDir(): string {
  const override = z.string().trim().min(1).optional().parse(process.env.YOO_DATA_DIR);
  return override ?? join(homedir(), ".yoo");
}

/**
 * The optional loopback API token (YOO_REQUIRE_TOKEN=1 on the runtime). Local client
 * processes read it from the env or the 0600 token file; "" when hardening is off.
 */
export function runtimeToken(): string {
  const fromEnv = z.string().trim().min(1).optional().parse(process.env.YOO_RUNTIME_TOKEN);
  if (fromEnv) return fromEnv;
  try {
    return readFileSync(join(dataDir(), "runtime.token"), "utf8").trim();
  } catch {
    return "";
  }
}

export function runtimePort(): number {
  return z.coerce.number().int().min(1024).max(65535).parse(process.env.YOO_RUNTIME_PORT ?? 7420);
}

export function runtimeUrl(): string {
  return `http://127.0.0.1:${runtimePort()}`;
}
