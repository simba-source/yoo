import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { Conversation } from "../dist/conversation.js";
import { TranscriptStore } from "../dist/transcripts.js";
import { runtime } from "./runtime.mjs";

const post = (base, path, body, headers = {}) => fetch(`${base}${path}`, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

async function until(fn, ms = 3000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await pause(50);
  }
  return null;
}

test("transcript store records, lists and reads calls; rejects bad ids", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yoo-transcripts-"));
  const store = new TranscriptStore(dir);
  const callId = randomUUID();
  store.record(callId, "system", "Call started.");
  store.record(callId, "user", "hello there");
  store.record(callId, "agent", "hi");
  store.record(callId, "system", "Call ended.");
  store.record("not-a-uuid", "user", "dropped");
  store.record(callId, "user", "   ");
  assert.ok(await until(() => existsSync(join(dir, `${callId}.jsonl`))));
  await until(async () => (await store.list()).length === 1);
  const list = await store.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].callId, callId);
  assert.equal(list[0].turns, 2); // system lines are not turns
  const lines = await store.get(callId);
  assert.deepEqual(lines.map(line => [line.role, line.text]), [
    ["system", "Call started."], ["user", "hello there"], ["agent", "hi"], ["system", "Call ended."],
  ]);
  assert.equal(await store.get(randomUUID()), null);
  assert.equal(await store.get("..%2fetc"), null);
});

test("conversation records start, captions and end to the sink", () => {
  const events = [];
  let session;
  const call = new Conversation(
    next => { session = next; }, Date.now,
    (callId, role, text) => events.push({ callId, role, text }),
  );
  call.setUi(true);
  const { token } = call.host({ op: "attach", workspace: "t", mode: "mcp" });
  const host = event => call.host(event, `Bearer ${token}`);
  call.ui({ op: "start" });
  const callId = session.callId;
  call.ui({ op: "final", callId, id: randomUUID(), text: "hi" });
  const turn = host({ op: "poll" }).turn;
  host({ op: "reply", id: turn.id, text: "hello" });
  call.ui({ op: "hangup", callId });
  assert.deepEqual(events.map(event => [event.role, event.text]), [
    ["system", "Call started."], ["user", "hi"], ["agent", "hello"], ["system", "Call ended."],
  ]);
  assert.ok(events.every(event => event.callId === callId));
});

test("transcript endpoint needs the bearer; YOO_REQUIRE_TOKEN gates local APIs", { timeout: 20000 }, async t => {
  const { base, data } = await runtime(t, { YOO_REQUIRE_TOKEN: "1" });
  const tokenFile = join(data, "runtime.token");
  assert.ok(await until(() => existsSync(tokenFile)), "token file written");
  const api = readFileSync(tokenFile, "utf8").trim();
  assert.ok(api.length >= 32);

  // No token header: every local API is closed, health stays open.
  assert.equal((await post(base, "/ui", { op: "open" })).status, 403);
  assert.equal((await post(base, "/host", { op: "attach", workspace: "t", mode: "mcp" })).status, 403);
  assert.equal((await fetch(`${base}/health`)).status, 200);

  const auth = { "X-Yoo-Token": api };
  const opened = await post(base, "/ui", { op: "open" }, auth);
  assert.equal(opened.status, 200);
  t.after(() => void post(base, "/ui", { op: "close" }, auth).catch(() => {}));
  const attached = await post(base, "/host", { op: "attach", workspace: "t", mode: "mcp" }, auth);
  assert.equal(attached.status, 200);
  const { token } = await attached.json();
  const bearer = { ...auth, Authorization: `Bearer ${token}` };

  // Transcripts are host-only: wrong API token → 403, no bearer → 401.
  assert.equal((await post(base, "/transcripts", { op: "list" })).status, 403);
  assert.equal((await post(base, "/transcripts", { op: "list" }, auth)).status, 401);

  const { session } = await (await post(base, "/ui", { op: "start" }, auth)).json();
  const callId = session.callId;
  await post(base, "/ui", { op: "final", callId, id: randomUUID(), text: "saved words" }, auth);
  const { turn } = await (await post(base, "/host", { op: "poll" }, bearer)).json();
  await post(base, "/host", { op: "reply", id: turn.id, text: "saved answer" }, bearer);
  await post(base, "/ui", { op: "hangup", callId }, auth);

  const list = await until(async () => {
    const res = await post(base, "/transcripts", { op: "list" }, bearer);
    const body = await res.json();
    return body.transcripts?.length ? body.transcripts : null;
  });
  assert.ok(list, "transcript listed");
  assert.equal(list[0].callId, callId);
  const got = await (await post(base, "/transcripts", { op: "get", callId }, bearer)).json();
  assert.deepEqual(got.lines.map(line => line.text).slice(1, 3), ["saved words", "saved answer"]);
});
