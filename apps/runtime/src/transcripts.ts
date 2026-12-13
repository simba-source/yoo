import { appendFile, mkdir, readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { dataDir } from "@yoo/shared";

export type TranscriptLine = { at: string; role: "user" | "agent" | "system"; text: string };
export type TranscriptSummary = {
  callId: string; startedAt: string; endedAt: string; turns: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINE = 16_384;

function parse(content: string): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  for (const raw of content.split("\n")) {
    if (!raw || raw.length > MAX_LINE) continue;
    try {
      const line = JSON.parse(raw) as TranscriptLine;
      if (typeof line.at === "string" && typeof line.text === "string" &&
          (line.role === "user" || line.role === "agent" || line.role === "system")) {
        lines.push({ at: line.at, role: line.role, text: line.text.slice(0, 16_000) });
      }
    } catch { /* skip corrupt line */ }
  }
  return lines;
}

/**
 * Best-effort local call transcripts as JSONL under <dataDir>/transcripts.
 * Writes never block or fail a call; reads are host-only behind the bearer.
 */
export class TranscriptStore {
  private tails = new Map<string, Promise<void>>();

  constructor(readonly dir = join(dataDir(), "transcripts")) {}

  private file(callId: string) {
    return join(this.dir, `${callId}.jsonl`);
  }

  /** Fire-and-forget append, ordered per call. A full disk must not drop a turn. */
  record(callId: string, role: TranscriptLine["role"], text: string, at = new Date()) {
    if (!UUID.test(callId) || !text.trim()) return;
    const line = JSON.stringify({ at: at.toISOString(), role, text: text.slice(0, 16_000) });
    const tail = this.tails.get(callId) ?? Promise.resolve();
    const next = tail
      .then(() => mkdir(this.dir, { recursive: true, mode: 0o700 }))
      .then(() => appendFile(this.file(callId), `${line}\n`, { mode: 0o600 }))
      .catch(() => {});
    this.tails.set(callId, next);
    // One short-lived chain per call; one call at a time keeps this map tiny.
    void next.then(() => {
      if (this.tails.get(callId) === next) this.tails.delete(callId);
    });
  }

  async list(): Promise<TranscriptSummary[]> {
    let names: string[] = [];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    const summaries: TranscriptSummary[] = [];
    for (const name of names.slice(0, 512)) {
      const callId = name.endsWith(".jsonl") ? name.slice(0, -6) : "";
      if (!UUID.test(callId)) continue;
      try {
        const info = await stat(this.file(callId));
        if (info.size > 4_000_000) continue;
        const lines = parse(await readFile(this.file(callId), "utf8"));
        const first = lines[0];
        const last = lines[lines.length - 1];
        if (!first || !last) continue;
        summaries.push({
          callId,
          startedAt: first.at,
          endedAt: last.at,
          turns: lines.filter(line => line.role !== "system").length,
        });
      } catch { /* unreadable file */ }
    }
    return summaries.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 100);
  }

  async get(callId: string): Promise<TranscriptLine[] | null> {
    if (!UUID.test(callId)) return null;
    try {
      return parse(await readFile(this.file(callId), "utf8"));
    } catch {
      return null;
    }
  }
}
