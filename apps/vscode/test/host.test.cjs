"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable, Writable } = require("node:stream");
const { pair, Session } = require("../host");

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

function fakeRequest(requests, statusCode = 200) {
  return (url, options, receive) => new Writable({
    write(chunk, encoding, done) {
      requests.push({ url, options, body: JSON.parse(chunk.toString()) });
      const result = requests.length === 1 ? { token: "secret" } : { ok: true };
      const response = Readable.from([JSON.stringify(result)]);
      response.statusCode = statusCode;
      response.headers = { location: "http://example.invalid/" };
      receive(response);
      done();
    },
  });
}

test("fixed endpoint, one unauthenticated pair, bearer only in headers, never redirect", async () => {
  const requests = [];
  const payload = { code: "one-use", workspace: "example", mode: "chat" };
  const post = await pair(payload, fakeRequest(requests));
  await post({ op: "poll" }, new AbortController().signal);
  await post({ op: "disconnect" });
  await assert.rejects(post({ op: "poll" }));
  assert.equal(requests.length, 3);
  for (const [i, { url, options, body }] of requests.entries()) {
    assert.equal(url, "http://127.0.0.1:7420/host");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["Content-Type"], "application/json");
    assert.equal(options.headers.Authorization, i ? "Bearer secret" : undefined);
    assert.deepEqual(body, [{ op: "pair", ...payload }, { op: "poll" }, { op: "disconnect" }][i]);
  }
  await assert.rejects(pair(payload, fakeRequest(requests, 307)), { status: 307 });
  assert.equal(requests.length, 4);
});

function fakeHost(answer) {
  const events = [];
  const stopped = [];
  const host = {
    events, stopped, callId: "a", turn: null,
    session: new Session(async event => {
      events.push(event);
      if (host.reject === event.op) throw Object.assign(new Error("private"), { status: host.status });
      if (event.op === "poll") return { callId: host.callId, turn: host.turn };
      if (event.op === "reply") await host.ack?.promise;
      return { ok: true };
    }, answer, message => stopped.push(message)),
    async poll(id, callId = "a") {
      host.callId = callId;
      host.turn = id ? { id, text: `prompt ${id}` } : null;
      await host.session.poll();
      return host.session.current;
    },
  };
  return host;
}

test("repeat polls, ACK ordering, idle gaps, hangup and fresh call history", async () => {
  const seen = [];
  const host = fakeHost(async (text, history) => { seen.push(history); return `answered ${text}`; });
  host.ack = deferred();
  const first = await host.poll("1");
  assert.equal(first, await host.poll("1"));
  const next = await host.poll("2");
  assert.equal(first.controller.signal.aborted, true);
  assert.equal(next, await host.poll("2"));
  assert.equal(seen.length, 1);
  host.ack.resolve();
  await next.done;
  await host.poll(null);
  await (await host.poll("3")).done;
  await host.poll(null, null);
  await (await host.poll("4", "b")).done;
  assert.deepEqual(seen.map(h => h.length), [0, 1, 2, 0]);
  assert.deepEqual(seen[1], [{ user: "prompt 1", assistant: "answered prompt 1" }]);
});

test("polling continues during work; changing turn, cancelling or hanging up suppresses late answers", async () => {
  const waiting = deferred();
  const signals = [];
  const host = fakeHost(async (_, __, signal, state) => {
    signals.push(signal);
    await state("thinking");
    return waiting.promise;
  });
  const a = await host.poll("1");
  assert.equal(await host.poll("1"), a);
  const b = await host.poll("2");
  await host.poll(null);
  const c = await host.poll("3");
  const d = await host.poll("3", "b");
  await host.poll(null, null);
  assert.equal(signals.length, 4);
  assert.ok(signals.every(s => s.aborted));
  waiting.resolve("too late");
  await Promise.all([a.done, b.done, c.done, d.done]);
  assert.equal(host.events.filter(e => e.op === "poll").length, 7);
  assert.equal(host.events.filter(e => ["reply", "fail"].includes(e.op)).length, 0);
});

test("409 discards the stale exchange; model errors fail once without raw details", async () => {
  const host = fakeHost(async text => {
    if (text === "prompt 2") throw new Error("private text, C:\\user, secret");
    return "answer";
  });
  host.reject = "reply";
  host.status = 409;
  const stale = await host.poll("1");
  await stale.done;
  assert.equal(stale.controller.signal.aborted, true);
  assert.deepEqual(host.session.history, []);
  assert.equal(host.stopped.length, 0);
  await (await host.poll("2")).done;
  await host.poll("2");
  const failures = host.events.filter(e => e.op === "fail");
  assert.equal(failures.length, 1);
  assert.equal(failures[0].id, "2");
  assert.doesNotMatch(failures[0].message, /private|secret|user/);
});

test("401 during a state change stops polling and cancels work without sending another request", async () => {
  const host = fakeHost(async (_, __, ___, state) => { await state("typing"); return "never"; });
  host.reject = "state";
  host.status = 401;
  await host.poll("1");
  await host.poll("2");
  assert.equal(host.stopped.length, 1);
  assert.deepEqual(host.events.map(e => e.op), ["poll", "state"]);
});

test("poll transport failure stops the session and attempts a single disconnect", async () => {
  const host = fakeHost();
  host.reject = "poll";
  await host.poll();
  await host.poll();
  await host.session.stop();
  assert.equal(host.stopped.length, 1);
  assert.deepEqual(host.events.map(e => e.op), ["poll", "disconnect"]);
});
