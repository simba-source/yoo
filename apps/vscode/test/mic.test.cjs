"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { createPanelMic, matchWakePhrase } = require("../mic-client");
const { startHostListen, powershellPath } = require("../host-listen");
const { YooPanel } = require("../panel");

const CALL = "11111111-1111-4111-8111-111111111111";

function button() {
  return {
    textContent: "",
    disabled: true,
    attrs: {},
    setAttribute(name, value) { this.attrs[name] = value; },
  };
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function panelHtml() {
  const panel = new YooPanel({ extensionUri: { fsPath: join(__dirname, "..") } }, {
    Uri: { joinPath: (...parts) => ({ path: parts.join("/") }) },
  }, {});
  return panel.html({
    cspSource: "https://webview.test",
    asWebviewUri: (uri) => `https://webview.test${uri.path}`,
  });
}

test("unmute stays off until capture is live, and a blocked webview asks the host", async () => {
  const posts = [];
  const mute = button();
  const warn = { textContent: "" };
  let opens = 0;
  const mic = createPanelMic({
    post: (message) => posts.push(message),
    button: mute,
    warn,
    speechCtor: null,
    getUserMedia: async () => { opens += 1; throw Object.assign(new Error("denied"), { name: "NotAllowedError" }); },
    uuid: () => "22222222-2222-4222-8222-222222222222",
  });
  assert.equal(mute.textContent, "Unmute");
  assert.equal(mute.disabled, false);
  await mic.toggle();
  assert.equal(opens, 0, "no SpeechRecognition means the webview cannot transcribe, so it must not pretend getUserMedia is enough");
  assert.equal(mute.textContent, "Unmute");
  assert.equal(mute.attrs["aria-pressed"], "false");
  assert.deepEqual(posts.at(-1), { type: "mic", enabled: true, capture: "host" });
  const started = posts.length;
  await mic.toggle();
  assert.equal(posts.length, started, "a second Unmute while the mic is opening must not restart capture");
  mic.onHostState({ live: true });
  assert.equal(mute.textContent, "Mute");
  assert.equal(warn.textContent, "");
  assert.equal(mic.snapshot().live, true);
  mic.onHostState({ live: false, reason: "Microphone is blocked." });
  assert.equal(mute.textContent, "Unmute");
  assert.equal(warn.textContent, "Microphone is blocked.");
  assert.equal(mic.blockedReason(), "Microphone is blocked.");
});

test("speech recognition permission error does not stick the button on Mute", async () => {
  const posts = [];
  const mute = button();
  class Speech {
    start() { this.onerror?.({ error: "not-allowed" }); }
    abort() { this.aborted = true; }
  }
  const mic = createPanelMic({
    post: (message) => posts.push(message),
    button: mute,
    warn: { textContent: "" },
    speechCtor: Speech,
    getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
    uuid: () => "22222222-2222-4222-8222-222222222222",
  });
  await mic.toggle();
  assert.equal(mute.textContent, "Unmute");
  assert.equal(posts.some((message) => message.type === "mic" && message.enabled && message.capture === "webview"), false);
  assert.deepEqual(posts.at(-1), { type: "mic", enabled: true, capture: "host" });
});

test("a heard utterance is posted, no-speech does not unmute, and polls do not cut the mic", async () => {
  const posts = [];
  const mute = button();
  const stopped = [];
  class Speech {
    start() { Speech.current = this; }
    abort() { stopped.push(this); }
  }
  const mic = createPanelMic({
    post: (message) => posts.push(message),
    button: mute,
    warn: { textContent: "" },
    speechCtor: Speech,
    getUserMedia: async () => ({ getTracks: () => [{ stop() { stopped.push("track"); } }] }),
    uuid: () => "33333333-3333-4333-8333-333333333333",
  });
  mic.noteCall(CALL);
  await flush();
  assert.equal(mute.textContent, "Mute");
  assert.equal(posts.at(-1).capture, "webview");
  const before = posts.length;
  mic.noteCall(CALL);
  mic.noteCall(CALL);
  await flush();
  assert.equal(posts.length, before);
  assert.equal(mute.textContent, "Mute");
  Speech.current.onerror({ error: "no-speech" });
  Speech.current.onerror({ error: "aborted" });
  assert.equal(mute.textContent, "Mute");
  assert.equal(mic.snapshot().live, true);
  Speech.current.onresult({
    resultIndex: 0,
    results: { length: 1, 0: { isFinal: true, 0: { transcript: "  ship the fix  " } } },
  });
  assert.deepEqual(posts.at(-1), {
    type: "ui",
    event: {
      op: "final", callId: CALL, id: "33333333-3333-4333-8333-333333333333", text: "ship the fix",
    },
  });
  await mic.toggle();
  assert.equal(mute.textContent, "Unmute");
  assert.equal(posts.at(-1).enabled, false);
  assert.equal(stopped.length > 0, true);
  mic.noteCall(null);
  await flush();
  assert.equal(mic.snapshot().callId, null);
  assert.equal(mute.textContent, "Unmute");
});

test("host listener lines become transcripts and mute stops the process", async () => {
  const events = [];
  let child;
  const handle = startHostListen({
    platform: "win32",
    scriptPath: "speech-host.ps1",
    spawnImpl: () => {
      const { EventEmitter } = require("node:events");
      child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdout.setEncoding = () => {};
      child.stderr.setEncoding = () => {};
      child.kill = () => { child.killed = true; };
      return child;
    },
    onReady: () => events.push("ready"),
    onFinal: (text) => events.push(text),
    onError: (message) => events.push(`error:${message}`),
  });
  child.stdout.emit("data", 'noise\n{"type":"ready"}\n{"type":"final","text":" hello there "}\n');
  assert.deepEqual(events, ["ready", "hello there"]);
  handle.stop();
  assert.equal(child.killed, true);
  child.stdout.emit("data", '{"type":"final","text":"too late"}\n');
  assert.deepEqual(events, ["ready", "hello there"]);
});

test("panel forwards a host transcript as a final turn and mute stops listening", async () => {
  const sent = [];
  let listener;
  const posted = [];
  const panel = new YooPanel({ extensionUri: { fsPath: join(__dirname, "..") } }, {
    Uri: { joinPath: (...parts) => ({ path: parts.join("/") }) },
  }, {
    session: { callId: CALL },
    async send(event) { sent.push(event); },
  }, (opts) => {
    listener = opts;
    return { stop() { listener.stopped = true; } };
  });
  panel.post = (message) => posted.push(message);
  await panel.onMessage({ type: "mic", enabled: true, capture: "webview" });
  assert.equal(listener, undefined);
  await panel.onMessage({ type: "mic", enabled: true, capture: "host" });
  listener.onReady();
  assert.deepEqual(posted.at(-1), { type: "mic-state", live: true });
  listener.onFinal("  hello from the mic  ");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op, "final");
  assert.equal(sent[0].callId, CALL);
  assert.equal(sent[0].text, "hello from the mic");
  assert.match(sent[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  listener.onFinal("   ");
  assert.equal(sent.length, 1);
  await panel.onMessage({ type: "mic", enabled: false });
  assert.equal(listener.stopped, true);
  assert.deepEqual(posted.at(-1), { type: "mic-state", live: false });
  listener.onFinal("after mute");
  assert.equal(sent.length, 1);
});

test("wake phrase matches only at the start and returns the remainder", () => {
  assert.equal(matchWakePhrase("hey yoo"), "");
  assert.equal(matchWakePhrase("  Hey Yoo!  "), "");
  assert.equal(matchWakePhrase("Hey Yoo, ship the fix"), "ship the fix");
  assert.equal(matchWakePhrase("okay yoo what changed"), "what changed");
  assert.equal(matchWakePhrase("say hey yoo later"), null);
  assert.equal(matchWakePhrase("hey yoodle"), null);
  assert.equal(matchWakePhrase(""), null);
  assert.equal(matchWakePhrase("computer, open the pod bay doors", ["computer"]), "open the pod bay doors");
});

test("hands-free wake starts only on the phrase, stops in call, resumes after hangup", async () => {
  const posts = [];
  const wakes = [];
  const mute = button();
  class Speech {
    start() { Speech.current = this; }
    abort() { this.aborted = true; }
  }
  const mic = createPanelMic({
    post: (message) => posts.push(message),
    button: mute,
    warn: { textContent: "" },
    speechCtor: Speech,
    getUserMedia: null,
    uuid: () => "44444444-4444-4444-8444-444444444444",
    wake: { onWake: (remainder) => wakes.push(remainder) },
  });
  assert.equal(mic.snapshot().wake, false);
  assert.equal(mic.setWake(true), true);
  const first = Speech.current;
  assert.ok(first, "wake recognizer started");
  assert.equal(mic.snapshot().wake, true);
  first.onresult({ resultIndex: 0, results: { length: 1, 0: { isFinal: true, 0: { transcript: "unrelated chatter" } } } });
  assert.equal(wakes.length, 0);
  first.onresult({ resultIndex: 0, results: { length: 1, 0: { isFinal: true, 0: { transcript: "Hey Yoo, fix the flaky test" } } } });
  assert.deepEqual(wakes, ["fix the flaky test"]);
  assert.equal(first.aborted, true, "wake capture stops once the phrase lands");
  // A call starts: wake stays out of the way of the call mic.
  mic.noteCall(CALL);
  await flush();
  assert.equal(mic.snapshot().live, true, "call mic takes over");
  assert.equal(mic.snapshot().wake, false);
  // Hang up: wake listening resumes without a toggle.
  mic.noteCall(null);
  await flush();
  assert.equal(mic.snapshot().wake, true);
  assert.ok(Speech.current && Speech.current !== first);
  // Disabling stops the recognizer.
  assert.equal(mic.setWake(false), false);
  assert.equal(Speech.current.aborted, true);
  assert.equal(mic.snapshot().wake, false);
});

test("a blocked hands-free mic turns itself off with a reason", () => {
  const errors = [];
  class Speech {
    start() { Speech.current = this; }
    abort() { this.aborted = true; }
  }
  const mic = createPanelMic({
    post: () => {},
    button: button(),
    warn: { textContent: "" },
    speechCtor: Speech,
    getUserMedia: null,
    uuid: () => "55555555-5555-4555-8555-555555555555",
    wake: { onWake: () => {}, onError: (reason) => errors.push(reason) },
  });
  mic.setWake(true);
  Speech.current.onerror({ error: "not-allowed" });
  assert.equal(mic.wakeActive(), false);
  assert.equal(errors.length, 1);
  assert.match(mic.blockedReason(), /Hands-free mic blocked/);
});

test("call panel offers the Hands-free toggle and wake wiring", () => {
  const html = panelHtml();
  assert.match(html, /id="wake"/);
  assert.match(html, /yooMic\.setWake\(/);
  assert.match(html, /onWake/);
  assert.match(html, /handsfree/);
});

test("windows speech host script parses", () => {
  if (process.platform !== "win32") return;
  const script = join(__dirname, "..", "speech-host.ps1");
  const command = `$e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${script.replace(/'/g, "''")}', [ref]$null, [ref]$e); if ($e) { $e | ForEach-Object { $_.ToString() }; exit 1 }`;
  const result = spawnSync(powershellPath(), ["-NoProfile", "-Command", command], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("call panel wires Call, Unmute, and Hang up without a dead mute handler", () => {
  const html = panelHtml();
  assert.match(html, /id="mute"[^>]*>Unmute</);
  assert.match(html, /yooMic\.toggle\(\)/);
  assert.match(html, /yooMic\.mute\(\)/);
  assert.match(html, /yooMic\.noteCall\(callId \|\| null\)/);
  assert.match(html, /op: "start"/);
  assert.match(html, /op: "hangup"/);
  assert.match(html, /type: "connect-agent"/);
  assert.doesNotMatch(html, /onerror = \(\) => \{ mic = false/);
  assert.doesNotMatch(html, /catch \{\}/);
  const source = readFileSync(join(__dirname, "../panel.js"), "utf8");
  assert.match(source, /enableScripts: true/);
  assert.match(source, /localResourceRoots/);
});
