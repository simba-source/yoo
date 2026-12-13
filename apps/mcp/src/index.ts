#!/usr/bin/env node
import { setTimeout as pause } from "node:timers/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ReplyText, SESSION_URI, WorkState, type HostEvent, type TranscriptEvent } from "@yoo/protocol";
import { runtimeToken, runtimeUrl } from "@yoo/shared";
import { z } from "zod";

const server = new McpServer(
  { name: "yoo", version: "0.0.1" },
  {
    instructions: "Yoo voice call loop: after yoo_connect succeeds, keep the call alive by " +
      "repeatedly calling yoo_listen (it waits for the call to start and for the user's next " +
      "turn). Answer every turnId with yoo_speak, or yoo_ask to ask a question back. Report " +
      "real activity with yoo_set_state (thinking/typing/mousing) while you work. On a " +
      "timedOut result, listen again. End with yoo_hangup only when the user ends the call.",
  },
);
let token = "";
let busy = false;
const connect = "Focus Yoo Call (IDE command Yoo: Open Beside Agents or Yoo: Open Panel), then call yoo_connect with an empty code. Pairing codes are optional when the panel is open.";
const turnId = z.string().uuid().describe("The turnId returned by yoo_listen or yoo_ask");
const timeoutMs = z.number().int().min(250).max(45000).default(20000);
type Result = {
  token?: string; state?: string; pending?: number; callId?: string | null;
  turn?: { id: string; text: string } | null;
};

async function post(event: HostEvent | TranscriptEvent, signal?: AbortSignal): Promise<Result> {
  if (!token && event.op !== "pair" && event.op !== "attach") throw new Error(connect);
  const timeout = AbortSignal.timeout(3500);
  const path = event.op === "list" || event.op === "get" ? "/transcripts" : "/host";
  const api = runtimeToken();
  const res = await fetch(`${runtimeUrl()}${path}`, {
    method: "POST", redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(api ? { "X-Yoo-Token": api } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(event), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (res.status === 401) {
    token = "";
    throw new Error(connect);
  }
  if (res.status === 409) throw new Error("This turn ended or was cancelled. Listen again.");
  if (!res.ok) throw new Error("Yoo rejected the request. Check the UI.");
  return await res.json() as Result;
}

function result(value: unknown, isError = false) {
  return { isError, content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

async function run(fn: () => Promise<unknown>) {
  try {
    return result(await fn());
  } catch (error) {
    const message = error instanceof Error && !(error instanceof TypeError)
      ? error.message : "Runtime unavailable. Reopen the Yoo Call panel so the extension can start it.";
    return result({ error: message }, true);
  }
}

async function status() {
  if (!token) return { paired: false, hint: connect };
  const { callId, state, pending } = await post({ op: "status" });
  return { paired: true, inCall: Boolean(callId), state, pending };
}

server.resource("session", SESSION_URI, { mimeType: "application/json" }, async () => ({
  contents: [{ uri: SESSION_URI, text: JSON.stringify(await status().catch(() => ({ paired: false }))) }],
}));
server.tool("yoo_call_status", "Check pairing and pending count (no transcript).", {}, () => run(status));
server.tool("yoo_ensure_ui", "Check Yoo runtime health. Prefer focusing the Call panel (Yoo: Open Beside Agents) before connect.", {}, () => run(async () => {
  const res = await fetch(`${runtimeUrl()}/health`, { redirect: "error", signal: AbortSignal.timeout(2500) });
  return {
    available: res.ok && (await res.json() as { protocol?: number }).protocol === 2,
    hint: connect,
    focusCommand: "yoo.openBesideAgents",
  };
}));
// Empty string = localhost attach when the sidebar owns /ui. Keep the field
// present (not .optional()) so clients that mark every property required still work.
server.tool("yoo_connect", "Attach this MCP process to the open Yoo sidebar (or pass a legacy pairing code).", {
  code: z.string().trim().regex(/^([a-f0-9]{16})?$/).default("").describe(
    "Leave empty to attach to the open Yoo sidebar. Pass a 16-hex pairing code only for legacy debug pairing.",
  ),
}, ({ code }) => run(async () => {
  const pair = code
    ? await post({ op: "pair", code, workspace: "MCP", mode: "mcp" })
    : await post({ op: "attach", workspace: "MCP", mode: "mcp" });
  token = pair.token ?? "";
  return status();
}));

// Polling never consumes a turn. Retrying after a tool cancellation is safe.
// listen also waits for the user to press Call, so an agent can start its loop first.
async function listen(ms: number, signal: AbortSignal, question?: { id: string; text: string }) {
  if (busy) throw new Error("Another listen is pending.");
  busy = true;
  try {
    const deadline = Date.now() + ms;
    if (question) await post({ op: "reply", ...question }, signal);
    let callId = (await post({ op: "status" }, signal)).callId;
    while (!callId) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return { timedOut: true, noCall: true };
      await pause(Math.min(500, remaining), undefined, { signal });
      callId = (await post({ op: "status" }, signal)).callId;
    }
    do {
      const response = await post({ op: "poll" }, signal);
      if (response.callId !== callId) return { ended: true };
      if (response.turn) {
        const { id, text } = response.turn;
        await post({ op: "state", id, state: "thinking" }, signal);
        return { turnId: id, text, timedOut: false };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await pause(Math.min(250, remaining), undefined, { signal });
    } while (Date.now() < deadline);
    return { timedOut: true };
  } finally {
    busy = false;
  }
}

server.tool("yoo_listen", "Wait for a call (if needed) and get the oldest unanswered turn. Return its turnId with your reply.",
  { timeoutMs }, (args, extra) => run(() => listen(args.timeoutMs, extra.signal)));
server.tool("yoo_speak", "Answer one turn. Yoo queues the caption for playback.",
  { turnId, text: ReplyText }, args => run(() => post({ op: "reply", id: args.turnId, text: args.text })));
server.tool("yoo_ask", "Answer with a question and wait for the next queued turn.",
  { turnId, prompt: ReplyText, timeoutMs }, (args, extra) => run(() =>
    listen(args.timeoutMs, extra.signal, { id: args.turnId, text: args.prompt })));
server.tool("yoo_set_state", "Report actual activity: thinking, typing (editing), mousing (reading).",
  { turnId, state: WorkState }, args => run(() => post({ op: "state", id: args.turnId, state: args.state })));
server.tool("yoo_hangup", "End this MCP call and clear pending turns.", {}, () => run(async () => {
  const { callId } = await post({ op: "status" });
  return callId ? post({ op: "hangup", callId }) : { ended: true };
}));
server.tool("yoo_transcripts", "List locally saved call transcripts, or fetch one call's lines. Local disk only; nothing leaves the machine.",
  { callId: z.string().uuid().optional().describe("Omit to list recent calls; pass a callId to fetch its transcript.") },
  args => run(() => args.callId ? post({ op: "get", callId: args.callId }) : post({ op: "list" })));

await server.connect(new StdioServerTransport());
