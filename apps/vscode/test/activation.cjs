"use strict";

// Loaded by desktop VS Code's --extensionTestsPath. Never asks for a model.
const assert = require("node:assert/strict");
const vscode = require("vscode");

exports.run = async function run() {
  const adapter = vscode.extensions.getExtension("yoo-local.yoo-vscode");
  assert.ok(adapter, "Yoo extension not loaded");
  await adapter.activate();
  const commands = await vscode.commands.getCommands();
  for (const name of [
    "yoo.openPanel", "yoo.openBesideAgents", "yoo.startCall", "yoo.hangup", "yoo.connect", "yoo.disconnect",
  ]) {
    assert.ok(commands.includes(name), name);
  }
  assert.equal(typeof vscode.lm.selectChatModels, "function");
  assert.equal(typeof vscode.LanguageModelChatMessage.User, "function");
  assert.equal(typeof vscode.LanguageModelToolCallPart, "function");
  assert.equal(typeof vscode.LanguageModelToolResultPart, "function");
  await vscode.commands.executeCommand("yoo.disconnect");
  console.log("Yoo extension activated; commands and language model API available.");
};
