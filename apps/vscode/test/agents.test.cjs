"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { neutralAgentName, detectAgents } = require("../agents");

test("model names stay neutral and only match what the model actually is", () => {
  assert.equal(neutralAgentName({ vendor: "copilot", family: "claude-3.5", name: "Claude Sonnet" }), "Claude");
  assert.equal(neutralAgentName({ vendor: "copilot", name: "gpt-4o", id: "gpt-4o" }), "ChatGPT");
  assert.equal(neutralAgentName({ vendor: "copilot", family: "copilot", name: "GitHub Copilot" }), "Chat model");
  assert.equal(neutralAgentName({ name: "Gemini 2" }), "Gemini");
  assert.doesNotMatch(neutralAgentName({ vendor: "copilot", family: "gpt-4.1", name: "GPT-4.1" }), /copilot/i);
});

test("Cursor is listed from its chat command, and other names only when a model exists", async () => {
  const cursorOnly = await detectAgents({
    commands: { getCommands: async () => ["composer.createNew", "workbench.action.chat.open"] },
    lm: { selectChatModels: async () => [] },
  });
  assert.deepEqual(cursorOnly.map((agent) => agent.name), ["Cursor agent"]);

  const withClaude = await detectAgents({
    commands: { getCommands: async () => ["composer.createNew"] },
    lm: { selectChatModels: async () => [{ id: "claude-sonnet", vendor: "copilot", name: "claude-3.5-sonnet" }] },
  });
  assert.deepEqual(withClaude.map((agent) => ({ name: agent.name, kind: agent.kind })), [
    { name: "Cursor agent", kind: "mcp" },
    { name: "Claude", kind: "lm" },
  ]);
  assert.equal(withClaude.some((agent) => /chatgpt|copilot/i.test(agent.name)), false);

  const chatOnly = await detectAgents({
    commands: { getCommands: async () => [] },
    lm: { selectChatModels: async () => [{ id: "gpt-4o", name: "gpt-4o" }, { id: "gpt-4.1", name: "gpt-4.1" }] },
  });
  assert.deepEqual(chatOnly.map((agent) => agent.name), ["ChatGPT"]);
});
