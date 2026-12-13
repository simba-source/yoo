import { randomBytes, randomUUID } from "node:crypto";
import type { HostEvent, SessionSnapshot, UiEvent } from "@yoo/protocol";

type Turn = { id: string; text: string };
const fresh = (): SessionSnapshot => ({
  callId: null, agent: null, pairing: null, captions: [], pending: 0, state: "idle", notice: "", theme: null,
});

export class Rejected extends Error {
  constructor(readonly status: number) { super("Request rejected"); }
}

/** One UI, one paired consumer. Only this object can advance the head of the FIFO. */
export class Conversation {
  private view = fresh();
  private queue: Turn[] = [];
  private seen = new Set<string>();
  private token = "";
  private pairUntil = 0;
  private lastSeen = 0;
  private deadline = 0;
  private uiOpen = false;

  constructor(
    private publish: (view: SessionSnapshot) => void,
    private now = Date.now,
    /** Best-effort local transcript sink. Never throws into the call path. */
    private record: (callId: string, role: "user" | "agent" | "system", text: string) => void = () => {},
  ) {}

  /** True when the bearer matches the currently paired host. */
  authorize(authorization?: string) {
    return Boolean(this.token) && authorization === `Bearer ${this.token}`;
  }

  /** Snapshot for the IDE panel HTTP poll path. */
  session() {
    return this.view;
  }

  hasUi() {
    return this.uiOpen;
  }

  /** Claim or release the single Call UI (sidebar panel or browser socket). */
  setUi(open: boolean) {
    this.uiOpen = open;
    this.reset();
  }

  private update(patch: Partial<SessionSnapshot>) {
    this.view = { ...this.view, ...patch, pending: this.queue.length };
    this.publish(this.view);
  }

  private line(role: "user" | "agent" | "system", text: string) {
    if (this.view.callId) this.record(this.view.callId, role, text);
    return [...this.view.captions, { id: randomUUID(), role, text }].slice(-60);
  }

  private end(notice: string, detach = false) {
    if (this.view.callId) this.record(this.view.callId, "system", "Call ended.");
    this.queue = [];
    this.seen.clear();
    this.deadline = 0;
    if (detach) this.token = "";
    // A plain hangup keeps the paired host's theme; detaching clears it with the agent.
    this.update({
      ...fresh(), agent: detach ? null : this.view.agent,
      theme: detach ? null : this.view.theme, notice,
    });
  }

  reset() {
    this.end("", true);
  }

  tick() {
    const now = this.now();
    if (this.view.pairing && now >= this.pairUntil) {
      this.update({ pairing: null, notice: "Code expired. Generate a new code." });
    }
    const lease = this.view.agent?.mode === "mcp" ? 300_000 : 15_000;
    if (this.token && now - this.lastSeen >= lease) {
      this.end("Agent disconnected. Pair again to resume.", true);
    } else if (this.deadline && now >= this.deadline) {
      this.finish("system", "The agent timed out. Check the IDE for prompts and try again.");
    }
  }

  ui(event: UiEvent) {
    this.tick();
    if (event.op === "disconnect") return this.reset();
    if (event.op === "pair" && !this.token) {
      this.pairUntil = this.now() + 120_000;
      const code = randomBytes(8).toString("hex");
      return this.update({ pairing: { code, kind: event.kind }, notice: "" });
    }
    if (!this.token) return;
    if (event.op === "start" && !this.view.callId) {
      const callId = randomUUID();
      this.record(callId, "system", "Call started.");
      return this.update({ callId, state: "listening", notice: "" });
    }
    if (!("callId" in event) || event.callId !== this.view.callId) return;
    if (event.op === "hangup") return this.end("Call ended.");
    if (event.op === "cancel") {
      this.queue = [];
      this.deadline = 0;
      return this.update({ state: "listening", notice: "Interrupted. Pending turns cleared." });
    }
    if (this.seen.has(event.id)) return;
    if (this.queue.length >= 12 || this.seen.size >= 4096) {
      return this.update({ notice: "Turn not sent. Queue or call limit reached; wait or restart the call." });
    }
    this.seen.add(event.id);
    // Host IDs are never supplied by the browser, even across calls.
    this.queue.push({ id: randomUUID(), text: event.text });
    if (this.queue.length === 1) this.deadline = this.now() + 120_000;
    const auto = this.view.agent?.mode !== "mcp";
    this.update({
      captions: this.line("user", event.text), notice: "",
      state: auto && this.queue.length === 1 ? "thinking" : this.view.state,
    });
  }

  private finish(role: "system" | "agent", text: string) {
    this.queue.shift();
    this.deadline = this.queue.length ? this.now() + 120_000 : 0;
    this.update({
      captions: this.line(role, text),
      state: this.queue.length && this.view.agent?.mode !== "mcp" ? "thinking" : "listening",
    });
  }

  host(event: HostEvent, authorization?: string) {
    this.tick();
    if (event.op === "pair") {
      const pairing = this.view.pairing;
      if (!pairing || pairing.code !== event.code || (pairing.kind === "mcp") !== (event.mode === "mcp")) {
        throw new Rejected(401);
      }
      this.token = randomBytes(32).toString("hex");
      this.lastSeen = this.now();
      this.update({ pairing: null, agent: { workspace: event.workspace, mode: event.mode } });
      return { token: this.token };
    }
    if (event.op === "attach") {
      if (!this.uiOpen) throw new Rejected(401);
      // One consumer. A new localhost attach replaces the previous host so a
      // restarted Cursor agent can connect without waiting out the MCP lease.
      this.token = randomBytes(32).toString("hex");
      this.lastSeen = this.now();
      this.queue = [];
      this.deadline = 0;
      this.update({ pairing: null, agent: { workspace: event.workspace, mode: event.mode }, notice: "" });
      return { token: this.token };
    }
    if (!this.token || authorization !== `Bearer ${this.token}`) throw new Rejected(401);
    this.lastSeen = this.now();
    const { callId, state, pending } = this.view;
    const turn = this.queue[0];
    if (event.op === "status") return { callId, state, pending };
    if (event.op === "poll") return { callId, turn: turn ?? null };
    if (event.op === "theme") {
      this.update({ theme: { kind: event.kind, accent: event.accent ?? null } });
      return { ok: true };
    }
    if (event.op === "disconnect") {
      this.end("Disconnected by host.", true);
    } else if (event.op === "hangup") {
      if (callId !== event.callId) throw new Rejected(409);
      this.end("Call ended by host.");
    } else {
      if (!turn || event.id !== turn.id) throw new Rejected(409);
      if (event.op === "state") this.update({ state: event.state });
      else if (event.op === "reply") this.finish("agent", event.text);
      else this.finish("system", event.message || "Agent failed. Check your IDE and try again.");
    }
    return { ok: true };
  }
}
