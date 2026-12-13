"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { absorbHost, ABSORB_PROMPT } = require("../absorb");

function fixture({ absorbed = false, registered = true, changed = true, cursor = false } = {}) {
  const f = {
    calls: [], notices: [], runtimeStarts: 0, state: { "yoo.absorbed": absorbed },
  };
  const vscode = {
    commands: {
      async executeCommand(name, payload) {
        f.calls.push({ name, payload });
        if (name === "composer.createNew" && !cursor) throw new Error("no composer");
      },
    },
    window: {
      showInformationMessage: async (message, action) => {
        f.notices.push({ message, action });
        return undefined;
      },
    },
  };
  const context = {
    extensionPath: "/ext",
    globalState: {
      get: key => f.state[key],
      async update(key, value) { f.state[key] = value; },
    },
  };
  const deps = {
    ensureMcpRegistered: () => ({ registered, changed }),
    ensureRuntime: async () => { f.runtimeStarts += 1; },
  };
  return { f, vscode, context, deps };
}

test("first run absorbs: runtime warms, panel opens, the host agent gets the setup prompt", async () => {
  const { f, vscode, context, deps } = fixture();
  const result = await absorbHost(context, vscode, deps);
  assert.equal(result.absorbed, true);
  assert.equal(f.runtimeStarts, 1, "runtime is up before the agent reaches for tools");
  const names = f.calls.map(c => c.name);
  assert.equal(names[0], "yoo.openBesideAgents");
  assert.equal(names.at(-1), "workbench.action.chat.open", "falls back from composer to chat.open");
  assert.equal(f.calls.at(-1).payload.query, ABSORB_PROMPT);
  assert.match(ABSORB_PROMPT, /yoo_connect/);
  assert.equal(f.state["yoo.absorbed"], true, "absorb happens once per install");
  assert.equal(f.notices.length, 1, "fresh MCP registration offers a reload");
});

test("Cursor absorbs through composer.createNew", async () => {
  const { f, vscode, context, deps } = fixture({ cursor: true });
  const result = await absorbHost(context, vscode, deps);
  assert.equal(result.chat, "composer.createNew");
  assert.deepEqual(f.calls.map(c => c.name), ["yoo.openBesideAgents", "composer.createNew"]);
  assert.equal(f.calls[1].payload.partialState.text, ABSORB_PROMPT);
});

test("later activations stay silent", async () => {
  const { f, vscode, context, deps } = fixture({ absorbed: true });
  const result = await absorbHost(context, vscode, deps);
  assert.deepEqual(result, { absorbed: false, reason: "already" });
  assert.equal(f.calls.length + f.runtimeStarts + f.notices.length, 0);
});

test("no MCP server file means no absorb and no noise", async () => {
  const { f, vscode, context, deps } = fixture({ registered: false });
  const result = await absorbHost(context, vscode, deps);
  assert.deepEqual(result, { absorbed: false, reason: "mcp_unavailable" });
  assert.equal(f.state["yoo.absorbed"], false, "absorb retries next activation");
  assert.equal(f.calls.length, 0);
});

test("an unchanged MCP config still absorbs but skips the reload notice", async () => {
  const { f, vscode, context, deps } = fixture({ changed: false });
  const result = await absorbHost(context, vscode, deps);
  assert.equal(result.absorbed, true);
  assert.equal(f.notices.length, 0);
});
