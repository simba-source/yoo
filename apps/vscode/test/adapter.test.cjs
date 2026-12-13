"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { register } = require("../extension");
const { Session } = require("../host");
const { copilot } = require("../model");
const { editorTools } = require("../editor");

class Text {
  constructor(value) { this.value = value; }
}
class ToolCall {
  constructor(callId, name, input) { Object.assign(this, { callId, name, input }); }
}
class ToolResult {
  constructor(callId, content) { Object.assign(this, { callId, content }); }
}
const file = fsPath => ({ fsPath, scheme: "file", toString: () => fsPath });
const share = () => new ToolCall("read", "share_current_file", {});
const change = (before = "old", after = "new") => new ToolCall("edit", "replace_current_text", { before, after });

function fixture(...streams) {
  const root = path.resolve("example");
  const folder = { uri: file(root), name: "example" };
  const f = {
    folder, root, reads: 0, edits: [], prompts: [], requests: [], states: [],
    text: "let old = 1;", autoSave: "off", controller: new AbortController(),
    resolve: async p => p,
  };
  const doc = {
    uri: file(path.join(root, "file.js")), version: 1, eol: 1,
    getText() { f.reads++; return f.text; },
    positionAt: character => ({ line: 0, character }),
  };
  const editor = {
    document: doc,
    async edit(callback) {
      callback({ replace: (range, text) => f.edits.push({ range, text }) });
      return true;
    },
  };
  const model = {
    name: "Fake", id: "fake",
    async sendRequest(messages, options, token) {
      f.requests.push({ messages, options, token });
      const stream = streams.shift();
      if (!stream) throw new Error("Unexpected request");
      return { stream };
    },
  };
  const vscode = {
    env: {}, EndOfLine: { CRLF: 2 },
    workspace: {
      isTrusted: true, workspaceFolders: [folder], getWorkspaceFolder: () => folder,
      getConfiguration: () => ({ get: () => f.autoSave }),
    },
    window: {
      activeTextEditor: editor,
      async showWarningMessage(message, options, action) {
        f.prompts.push({ message, options, action });
        return f.choose?.(action);
      },
    },
    Range: class { constructor(start, end) { Object.assign(this, { start, end }); } },
    LanguageModelTextPart: Text, LanguageModelToolCallPart: ToolCall, LanguageModelToolResultPart: ToolResult,
    LanguageModelChatMessage: {
      User: content => ({ role: "user", content }),
      Assistant: content => ({ role: "assistant", content }),
    },
    CancellationTokenSource: class {
      token = { cancelled: false };
      cancel() { this.token.cancelled = true; }
      dispose() { this.token.disposed = true; }
    },
  };
  function ask(mode = "code", history = []) {
    const answer = copilot(vscode, { folder, root, model, mode },
      (...args) => editorTools(...args, filePath => f.resolve(filePath)));
    return answer("question", history, f.controller.signal, async value => { f.states.push(value); });
  }
  return Object.assign(f, { ask, model, editor, doc, vscode });
}

test("Chat streams text, passes history in order, never advertises or runs tools", async () => {
  const f = fixture([new Text("some "), new Text("text")], [share()]);
  assert.equal(await f.ask("chat", [{ user: "first", assistant: "answer" }]), "some text");
  assert.deepEqual(f.requests[0].messages.slice(1), [
    { role: "user", content: "first" }, { role: "assistant", content: "answer" },
    { role: "user", content: "question" },
  ]);
  assert.equal(f.requests[0].options.tools, undefined);
  await assert.rejects(f.ask("chat"));
  assert.equal(f.prompts.length + f.reads + f.edits.length, 0);
});

test("Coding: private tool parts, two distinct modal approvals and one exact editor edit", async () => {
  const f = fixture([share()], [change()], [new Text("Done")]);
  f.choose = action => action;
  assert.equal(await f.ask(), "Done");
  assert.deepEqual(f.prompts.map(p => p.action), ["Share Once", "Apply Once"]);
  assert.ok(f.prompts.every(p => p.options.modal && p.options.detail.includes("file.js")));
  assert.match(f.prompts[1].options.detail, /Before: "old"\s+After: "new"/);
  assert.equal(f.edits.length, 1);
  assert.equal(f.edits[0].text, "new");
  assert.equal(f.edits[0].range.start.character, 4);
  assert.equal(f.edits[0].range.end.character, 7);
  assert.deepEqual(f.requests.map(r => r.options.tools?.[0].name),
    ["share_current_file", "replace_current_text", undefined]);
  for (const [i, id] of [[1, "read"], [2, "edit"]]) {
    const messages = f.requests[i].messages;
    assert.equal(messages.at(-3).role, "assistant");
    assert.equal(messages.at(-3).content[0].callId, id);
    const result = messages.at(-2).content[0];
    assert.equal(messages.at(-2).role, "user");
    assert.ok(result instanceof ToolResult);
    assert.equal(result.callId, id);
    assert.match(result.content[0].value, i === 1 ? /let old/ : /unsaved/);
  }
  assert.ok(f.states.includes("mousing") && f.states.includes("typing"));
});

test("dismissing a share or replacement does not grant access or retry", async () => {
  const denied = fixture([share()], [new Text("Declined")]);
  await denied.ask();
  assert.equal(denied.reads, 0);
  assert.doesNotMatch(JSON.stringify(denied.requests), /let old/);
  assert.equal(denied.requests[1].options.tools, undefined);
  const f = fixture([share()], [change()], [new Text("Declined")]);
  f.choose = action => action === "Share Once" ? action : undefined;
  await f.ask();
  assert.equal(f.prompts.length, 2);
  assert.equal(f.edits.length, 0);
  assert.equal(f.requests[2].options.tools, undefined);
});

test("invalid, out-of-order, repeated and path-bearing tool calls never prompt", async () => {
  for (const calls of [
    [change()], [share(), share()], [new ToolCall("a", "run", {})],
    [new ToolCall("a", share().name, { path: "somewhere" })],
  ]) {
    const f = fixture(calls);
    await assert.rejects(f.ask());
    assert.equal(f.prompts.length + f.reads + f.edits.length, 0);
  }
});

test("other roots, non-file editors, symlink escapes and revoked trust cannot share", async () => {
  for (const mutate of [
    f => { f.doc.uri = file(path.resolve("other/file.js")); },
    f => { f.doc.uri.scheme = "untitled"; },
    f => { f.resolve = async () => path.resolve("other/file.js"); },
    f => { f.vscode.workspace.isTrusted = false; },
    f => { f.vscode.workspace.getWorkspaceFolder = () => undefined; },
  ]) {
    const f = fixture([share()], [new Text("No")]);
    mutate(f);
    await f.ask();
    assert.equal(f.prompts.length + f.reads + f.edits.length, 0);
  }
});

test("version, active editor, trust and Auto Save are checked again after approval", async () => {
  for (const mutate of [
    f => { f.doc.version++; },
    f => { f.vscode.window.activeTextEditor = undefined; },
    f => { f.vscode.workspace.isTrusted = false; },
    f => { f.autoSave = "afterDelay"; },
    f => { f.resolve = async () => path.resolve("other/file.js"); },
  ]) {
    const f = fixture([share()], [change()], [new Text("No")]);
    f.choose = action => {
      if (action === "Apply Once") mutate(f);
      return action;
    };
    await f.ask();
    assert.equal(f.prompts.length, 2);
    assert.equal(f.edits.length, 0);
  }
});

test("ambiguous edits, large replacements and Auto Save fail before the edit prompt", async () => {
  for (const mutate of [
    f => { f.text = "old old"; }, f => { f.autoSave = "onFocusChange"; },
    (_, request) => { request.input.after = "a".repeat(301); },
  ]) {
    const request = change();
    const f = fixture([share()], [request], [new Text("No")]);
    mutate(f, request);
    f.choose = action => action;
    await f.ask();
    assert.equal(f.prompts.length, 1);
    assert.equal(f.edits.length, 0);
  }
});

test("hangup while either approval is open cancels the model token and late approvals", async () => {
  for (const prompt of ["Share Once", "Apply Once"]) {
    const f = fixture([share()], [change()]);
    f.choose = action => {
      if (action === prompt) f.controller.abort();
      return action;
    };
    await assert.rejects(f.ask(), { name: "AbortError" });
    assert.ok(f.requests[0].token.cancelled && f.requests[0].token.disposed);
    if (prompt === "Share Once") assert.equal(f.reads, 0);
    assert.equal(f.edits.length, 0);
  }
});

test("cancelling during streaming suppresses late model parts", async () => {
  async function* stream() {
    yield new Text("working");
    f.controller.abort();
    yield share();
  }
  const f = fixture(stream());
  await assert.rejects(f.ask(), { name: "AbortError" });
  assert.equal(f.requests[0].token.cancelled, true);
  assert.equal(f.prompts.length, 0);
});

test("selection and diagnostics share focused context; replacements preview a diff", async () => {
  const f = fixture(
    [share()],
    [new ToolCall("diag", "share_diagnostics", {})],
    [new ToolCall("sel", "share_selection", {})],
    [change()],
    [new Text("Done")],
  );
  f.choose = action => action;
  f.diffs = [];
  f.editor.selection = { isEmpty: false };
  f.doc.getText = range => { f.reads++; return range ? "selected text" : f.text; };
  f.vscode.DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2 };
  f.vscode.languages = {
    getDiagnostics: () => [
      { severity: 0, message: "boom", range: { start: { line: 3 } }, source: "ts" },
      { severity: 2, message: "informational", range: { start: { line: 0 } } },
    ],
  };
  f.vscode.workspace.openTextDocument = async ({ content }) => ({ uri: file(`untitled:${content}`) });
  f.vscode.commands = { executeCommand: async (cmd, left, right) => { f.diffs.push({ cmd, left, right }); } };
  assert.equal(await f.ask(), "Done");
  // Only the share and the edit prompt a human; focus tools reuse the share consent.
  assert.deepEqual(f.prompts.map(p => p.action), ["Share Once", "Apply Once"]);
  assert.deepEqual(f.requests[1].options.tools.map(t => t.name),
    ["replace_current_text", "share_selection", "share_diagnostics"]);
  const roundResult = i => f.requests[i].messages.at(-2).content[0].content[0].value;
  assert.match(roundResult(2), /boom/);
  assert.doesNotMatch(roundResult(2), /informational/);
  assert.match(roundResult(3), /selected text/);
  assert.equal(f.edits.length, 1);
  assert.deepEqual(f.diffs.map(d => d.cmd), ["vscode.diff"]);
});

test("an empty selection and unavailable diagnostics end tool access without prompting", async () => {
  for (const [name, result] of [
    ["share_selection", /selection is empty/i],
    ["share_diagnostics", /unavailable/],
  ]) {
    const f = fixture([share()], [new ToolCall("x", name, {})], [new Text("No")]);
    f.choose = action => action;
    if (name === "share_selection") {
      f.editor.selection = { isEmpty: true };
      f.doc.getText = () => "";
    }
    assert.equal(await f.ask(), "No");
    assert.deepEqual(f.prompts.map(p => p.action), ["Share Once"]);
    assert.match(f.requests[2].messages.at(-2).content[0].content[0].value, result);
    assert.equal(f.requests[2].options.tools, undefined);
    assert.equal(f.edits.length, 0);
  }
});

test("paired adapter keeps only final text across turns, rejects stale approvals and resets on a new call", async () => {
  const f = fixture([share()], [new Text("summary")], [share()], [change()], [new Text("fresh")]);
  f.choose = action => action;
  const answer = copilot(f.vscode, { ...f, mode: "code" }, (...args) => editorTools(...args, f.resolve));
  const sent = [];
  let poll;
  const session = new Session(async event => {
    if (event.op === "poll") return poll;
    if (event.op === "state" && event.state === "typing" && event.id === "2") {
      throw Object.assign(new Error("stale approval"), { status: 409 });
    }
    sent.push(event);
  }, answer, () => {});
  async function turn(callId, id, text) {
    poll = { callId, turn: { id, text } };
    await session.poll();
    await session.current.done;
  }
  await turn("A", "1", "explain");
  await turn("A", "2", "change it");
  assert.deepEqual(f.requests[2].messages.slice(1).map(m => m.content), ["explain", "summary", "change it"]);
  assert.equal(f.prompts.at(-1).action, "Apply Once");
  assert.equal(f.edits.length, 0);
  await turn("B", "3", "start over");
  assert.deepEqual(f.requests.at(-1).messages.slice(1).map(m => m.content), ["start over"]);
  assert.deepEqual(sent.filter(e => e.op !== "state"), [
    { op: "reply", id: "1", text: "summary" }, { op: "reply", id: "3", text: "fresh" },
  ]);
  assert.doesNotMatch(JSON.stringify(sent), /let old/);
});

test("commands are opt-in, require trust and explicit selections, auto-attach and stop", async t => {
  const f = fixture();
  const api = f.vscode;
  const commands = {};
  const events = [];
  const choices = [];
  const status = { show() {}, hide() {}, text: "", tooltip: "", command: "" };
  api.StatusBarAlignment = { Left: 1 };
  api.window.createStatusBarItem = () => status;
  api.window.registerWebviewViewProvider = () => ({ dispose() {} });
  api.window.showInformationMessage = async () => {};
  api.window.showWarningMessage = async () => {};
  api.window.showErrorMessage = async () => {};
  api.workspace.onDidChangeWorkspaceFolders = () => {};
  api.Uri = { joinPath: () => ({}) };
  api.commands = {
    registerCommand: (name, command) => { commands[name] = command; },
    executeCommand: async name => {
      events.push({ execute: name });
      // Simulate older IDEs / missing aux contribution — fall back to primary.
      if (name === "yoo.panel.aux.focus" || name === "workbench.action.focusAuxiliaryBar") {
        throw new Error("aux unavailable in test");
      }
    },
  };
  api.extensionPath = path.resolve(__dirname, "..");
  api.window.showQuickPick = async items => {
    choices.push(items.map(i => i.label));
    return items.at(-1);
  };
  api.lm = { selectChatModels: async selector => { events.push(selector); return [f.model]; } };

  class FakeBridge {
    session = { callId: null, agent: null, captions: [], state: "idle", notice: "", pairing: null, pending: 0, theme: null };
    constructor(opts = {}) { events.push({ bridge: Boolean(opts.extensionPath) }); }
    async ensureOpen() { events.push({ open: true }); return this.session; }
    async attach({ workspace, mode }) {
      events.push({ attach: true, workspace, mode });
      this.session = { ...this.session, agent: { workspace, mode } };
      return async body => { events.push(body); return { callId: null, turn: null }; };
    }
    async send(event) { events.push({ ui: event }); return this.session; }
    async close() { events.push({ close: true }); }
  }

  const disconnect = register({ subscriptions: [], extensionPath: api.extensionPath }, api, async () => {
    throw new Error("legacy pair should not run");
  }, f.resolve, FakeBridge);
  t.after(disconnect);
  api.workspace.isTrusted = false;
  await commands["yoo.connect"]();
  assert.deepEqual(events.filter(e => !e.bridge), []);
  api.workspace.isTrusted = true;
  await commands["yoo.connect"]();
  assert.deepEqual(choices, [["example"], ["Chat", "Coding"], ["Fake"]]);
  await commands["yoo.disconnect"]();
  assert.ok(commands["yoo.openBesideAgents"]);
  assert.deepEqual(events.filter(e => !e.bridge), [
    { execute: "workbench.action.focusAuxiliaryBar" },
    { open: true },
    { vendor: "copilot" },
    { attach: true, workspace: "example", mode: "code" },
    { op: "poll" },
    { op: "disconnect" },
    { close: true },
  ]);
});

test("cursor connect asks the agent chat and does not require a pairing code", async t => {
  const f = fixture();
  const api = f.vscode;
  const commands = {};
  const events = [];
  const status = { show() {}, hide() {}, text: "", tooltip: "", command: "" };
  api.StatusBarAlignment = { Left: 1 };
  api.window.createStatusBarItem = () => status;
  api.window.registerWebviewViewProvider = () => ({ dispose() {} });
  api.window.showInformationMessage = async message => { events.push({ info: message }); };
  api.window.showWarningMessage = async () => {};
  api.window.showErrorMessage = async () => {};
  api.window.showQuickPick = async () => { throw new Error("no picker"); };
  api.window.showInputBox = async () => { throw new Error("no pairing code"); };
  api.workspace.onDidChangeWorkspaceFolders = () => {};
  api.Uri = { joinPath: () => ({}) };
  api.commands = {
    registerCommand: (name, command) => { commands[name] = command; },
    executeCommand: async (name, arg) => {
      events.push({ execute: name, arg });
      if (name === "yoo.panel.aux.focus" || name === "workbench.action.focusAuxiliaryBar") {
        throw new Error("aux unavailable in test");
      }
    },
  };
  api.lm = { selectChatModels: async selector => { events.push(selector || {}); return []; } };
  class FakeBridge {
    session = { callId: null, agent: null };
    async ensureOpen() { events.push({ open: true }); return this.session; }
    async attach() { throw new Error("attach should not run"); }
    async send() { throw new Error("send should not run"); }
    async close() {}
  }
  const disconnect = register({ subscriptions: [], extensionPath: path.resolve(__dirname, "..") }, api, async () => {
    throw new Error("legacy pair should not run");
  }, f.resolve, FakeBridge);
  t.after(disconnect);
  await commands["yoo.connect"]();
  const created = events.find(event => event.execute === "composer.createNew");
  assert.ok(created, "composer.createNew");
  assert.equal(created.arg.autoSubmit, true);
  assert.match(created.arg.partialState.text, /yoo_connect/);
  assert.match(created.arg.partialState.text, /empty code/);
  assert.equal(events.some(event => event.attach), false);
  assert.equal(events.some(event => event.info), false);
  assert.deepEqual(events.filter(event => event.vendor), [{ vendor: "copilot" }]);
});
