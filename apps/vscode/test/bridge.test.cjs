"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { PanelBridge } = require("../bridge");

function fakeServer(handlers) {
  return (url, init, callback) => {
    const path = new URL(url).pathname;
    const chunks = [];
    return {
      once(event, fn) { if (event === "error") this._error = fn; },
      end(payload) {
        const body = JSON.parse(payload || "{}");
        const result = handlers(path, body, init.headers || {});
        const res = {
          statusCode: result.status || 200,
          setEncoding() {},
          async *[Symbol.asyncIterator]() { yield JSON.stringify(result.body ?? {}); },
          destroy() {},
        };
        callback(res);
      },
    };
  };
}

test("panel bridge opens, polls, sends UI events and attaches without a code", async () => {
  const seen = [];
  let session = { callId: null, agent: null, captions: [], state: "idle", notice: "", pairing: null, pending: 0, theme: null };
  const request = fakeServer((path, body) => {
    seen.push({ path, body });
    if (path === "/ui" && body.op === "open") return { body: { session } };
    if (path === "/ui" && body.op === "poll") return { body: { session } };
    if (path === "/ui" && body.op === "start") {
      session = { ...session, callId: "11111111-1111-4111-8111-111111111111", state: "listening" };
      return { body: { session } };
    }
    if (path === "/ui" && body.op === "close") return { body: { ok: true } };
    if (path === "/host" && body.op === "attach") {
      session = { ...session, agent: { workspace: body.workspace, mode: body.mode } };
      return { body: { token: "secret-token" } };
    }
    if (path === "/host" && body.op === "poll") return { body: { callId: session.callId, turn: null } };
    return { status: 400, body: { error: "unexpected" } };
  });

  const updates = [];
  const bridge = new PanelBridge({
    request,
    extensionPath: __dirname,
    ensure: async () => ({ started: false, healthy: true }),
    onSession: snap => updates.push(snap),
  });
  await bridge.ensureOpen();
  assert.equal(bridge.open, true);
  const post = await bridge.attach({ workspace: "demo", mode: "chat" });
  assert.ok(seen.some(e => e.path === "/host" && e.body.op === "attach"));
  await bridge.send({ op: "start" });
  assert.equal(bridge.session.callId, "11111111-1111-4111-8111-111111111111");
  await post({ op: "poll" });
  assert.ok(seen.some(e => e.path === "/host" && e.body.op === "poll"));
  await bridge.close();
  assert.equal(bridge.open, false);
  assert.ok(updates.length >= 2);
});
