import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Conversation } from "../dist/conversation.js";

function fixture(mode = "chat") {
  let time = 0;
  let session;
  const call = new Conversation(next => { session = next; }, () => time);
  const ui = event => call.ui({ callId: session?.callId, ...event });
  ui({ op: "start" });
  assert.equal(session, undefined);
  ui({ op: "pair", kind: mode === "mcp" ? "mcp" : "vscode" });
  const pair = { op: "pair", code: session.pairing.code, workspace: "fixture", mode };
  const { token } = call.host(pair);
  assert.throws(() => call.host(pair), { status: 401 });
  assert.throws(() => call.host({ op: "poll" }), { status: 401 });
  assert.ok(!JSON.stringify(session).includes(token));
  const host = event => call.host(event, `Bearer ${token}`);
  ui({ op: "start" });
  const poll = () => host({ op: "poll" }).turn;
  return { ui, host, poll, view: () => session, advance(ms) { time += ms; call.tick(); } };
}

test("FIFO before listen, dedup, activity and exactly one completion", () => {
  const { ui, host, poll, view } = fixture("mcp");
  const first = { op: "final", id: randomUUID(), text: "first" };
  ui(first);
  ui(first);
  ui({ ...first, id: randomUUID(), text: "second" });
  assert.equal(view().pending, 2);
  const { id, text } = poll();
  assert.equal(text, "first");
  assert.equal(poll().id, id);
  host({ op: "state", id, state: "mousing" });
  assert.equal(view().state, "mousing");
  host({ op: "reply", id, text: "one" });
  assert.throws(() => host({ op: "reply", id, text: "late" }), { status: 409 });
  assert.equal(poll().text, "second");
  host({ op: "fail", id: poll().id, message: "declined" });
  assert.deepEqual(view().captions.map(line => line.text), ["first", "second", "one", "declined"]);
  assert.equal(poll(), null);
});

test("interrupt, hangup and expired leases reject stale work across calls", () => {
  const { ui, view, host, poll, advance } = fixture();
  const callId = view().callId;
  const event = { op: "final", id: randomUUID(), text: "stop", callId };
  ui(event);
  const { id } = poll();
  ui({ op: "cancel" });
  assert.equal(poll(), null);
  assert.throws(() => host({ op: "state", id, state: "typing" }), { status: 409 });
  ui({ ...event, id: randomUUID() });
  const late = poll();
  ui({ op: "hangup" });
  ui({ op: "start" });
  ui(event);
  assert.throws(() => host({ op: "reply", id: late.id, text: "old" }), { status: 409 });
  assert.deepEqual(view().captions, []);
  advance(15000);
  assert.equal(view().agent, null);
  assert.throws(poll, { status: 401 });
});

test("theme syncs from the host, survives a hangup and clears only on detach", () => {
  const { host, ui, view } = fixture();
  assert.equal(view().theme, null);
  host({ op: "theme", kind: "light", accent: "#1f9e78" });
  assert.deepEqual(view().theme, { kind: "light", accent: "#1f9e78" });
  ui({ op: "hangup" });
  assert.deepEqual(view().theme, { kind: "light", accent: "#1f9e78" });
  host({ op: "theme", kind: "dark" });
  assert.deepEqual(view().theme, { kind: "dark", accent: null });
  host({ op: "disconnect" });
  assert.equal(view().theme, null);
});

test("head timeout is visible, preserving later turns", () => {
  const { ui, view, poll, advance } = fixture("mcp");
  for (const text of ["one", "two"]) ui({ op: "final", id: randomUUID(), text });
  advance(120000);
  assert.equal(poll().text, "two");
  assert.match(view().captions.at(-1).text, /timed out/);
});
