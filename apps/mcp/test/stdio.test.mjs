import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { runtime } from "../../runtime/test/runtime.mjs";

test("real MCP stdio → HTTP → WebSocket; only paired host receives queued text", { timeout: 20000 }, async t => {
  const { base, port, socket } = await runtime(t);
  const origin = "https://example.org";
  assert.equal((await fetch(`${base}/host`, { method: "POST", headers: { origin } })).status, 403);
  assert.equal((await fetch(`${base}/session`)).status, 404);
  const foreign = socket(origin);
  await assert.rejects(once(foreign, "open"), /403/);
  const ws = socket();
  t.after(() => ws.close());
  let view;
  ws.on("message", raw => { view = JSON.parse(raw).session; });
  await once(ws, "message");
  async function ui(event) {
    ws.send(JSON.stringify({ callId: view.callId, ...event }));
    await once(ws, "message");
  }
  const client = new Client({ name: "yoo-test", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    env: { YOO_RUNTIME_PORT: String(port) },
  }));
  t.after(() => client.close());
  const tool = async (name, args = {}) => {
    const result = await client.callTool({ name: `yoo_${name}`, arguments: args });
    assert.equal(result.isError, false, name);
    return JSON.parse(result.content[0].text);
  };
  assert.equal((await tool("call_status")).paired, false);
  // Sidebar/open UI is enough — attach needs no pairing code.
  await tool("connect");
  // listen waits for the user to press Call instead of failing immediately.
  const early = await tool("listen", { timeoutMs: 300 });
  assert.equal(early.timedOut, true);
  assert.equal(early.noCall, true);
  await ui({ op: "start" });
  await ui({ op: "final", id: randomUUID(), text: "first" });
  assert.deepEqual(await tool("call_status"), { paired: true, inCall: true, state: "listening", pending: 1 });
  const { text, turnId } = await tool("listen");
  assert.equal(text, "first");
  await ui({ op: "final", id: randomUUID(), text: "second" });
  const next = await tool("ask", { turnId, prompt: "follow up?" });
  assert.equal(next.text, "second");
  await tool("speak", { turnId: next.turnId, text: "final answer" });
  assert.equal((await tool("listen", { timeoutMs: 300 })).timedOut, true);
  assert.deepEqual(view.captions.map(line => line.text), ["first", "second", "follow up?", "final answer"]);
  await tool("hangup");
  assert.equal((await tool("call_status")).inCall, false);
  // The call was transcribed locally; the paired host can read it back.
  let transcripts = [];
  for (let i = 0; i < 20 && !transcripts.length; i++) {
    ({ transcripts } = await tool("transcripts"));
    if (!transcripts.length) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(transcripts.length, 1);
  const { lines } = await tool("transcripts", { callId: transcripts[0].callId });
  assert.deepEqual(lines.map(line => line.text).slice(1, -1),
    ["first", "second", "follow up?", "final answer"]);
});
