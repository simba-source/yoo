"use strict";

/** Cursor command ids that mean this window has the Cursor agent chat. */
const CURSOR_COMMANDS = ["composer.createNew", "composer.new", "aichat.newchataction"];

/**
 * Neutral label for a language-model host. Never surfaces the vendor "Copilot".
 * Claude / ChatGPT are returned only when the model id actually says so.
 */
function neutralAgentName(model) {
  const blob = [model?.vendor, model?.family, model?.name, model?.id]
    .filter((part) => typeof part === "string" && part.trim())
    .join(" ");
  const text = blob.toLowerCase();
  if (text.includes("claude")) return "Claude";
  if (text.includes("gpt") || text.includes("chatgpt") || text.includes("openai")) return "ChatGPT";
  if (text.includes("gemini")) return "Gemini";
  if (text.includes("grok")) return "Grok";
  const raw = String(model?.family || model?.name || "").replace(/copilot/ig, " ").replace(/\s+/g, " ").trim();
  return raw || "Chat model";
}

/**
 * Agents this IDE can actually connect. Cursor is the MCP chat.
 * Language models are listed only when `vscode.lm` returns them.
 */
async function detectAgents(vscode) {
  const agents = [];
  let commands = [];
  try {
    if (typeof vscode.commands?.getCommands === "function") {
      commands = await vscode.commands.getCommands(true);
    }
  } catch {
    commands = [];
  }
  const has = (id) => Array.isArray(commands) && commands.includes(id);
  if (CURSOR_COMMANDS.some(has)) {
    agents.push({ id: "cursor", name: "Cursor agent", kind: "mcp" });
  } else if (has("workbench.action.chat.open")) {
    agents.push({ id: "ide", name: "IDE agent", kind: "mcp" });
  }

  let models = [];
  try {
    if (typeof vscode.lm?.selectChatModels === "function") {
      models = await vscode.lm.selectChatModels();
    }
  } catch {
    models = [];
  }
  const seen = new Set();
  for (const model of Array.isArray(models) ? models : []) {
    if (!model || typeof model.id !== "string" || !model.id) continue;
    const name = neutralAgentName(model);
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    agents.push({ id: `lm:${model.id}`, name, kind: "lm", model });
  }
  return agents;
}

module.exports = { CURSOR_COMMANDS, neutralAgentName, detectAgents };
