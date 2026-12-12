import { z } from "zod";

export function runtimePort(): number {
  return z.coerce.number().int().min(1024).max(65535).parse(process.env.YOO_RUNTIME_PORT ?? 7420);
}

export function runtimeUrl(): string {
  return `http://127.0.0.1:${runtimePort()}`;
}
