"use strict";

/**
 * First-run absorb: once per install, Yoo introduces itself to the host IDE.
 * Detects the IDE flavor (via mcp-register), makes sure the runtime is up, opens
 * the Call panel, and hands the IDE's own agent chat a setup prompt so the host's
 * agent completes the connection itself (yoo_ensure_ui → yoo_connect → listen loop).
 * Runs once (globalState flag); later activations stay silent.
 */
const { ensureMcpRegistered } = require("./mcp-register");
const { ensureRuntime } = require("./runtime");

const ABSORB_PROMPT =
  "Yoo was just installed in this IDE and its MCP tools (yoo_*) are now configured. " +
  "Verify the connection by calling yoo_ensure_ui. The Yoo Call panel is open and owns " +
  "the local call UI, so call yoo_connect with an empty code (no pairing code). " +
  "Then greet the user briefly through the call and keep it alive: yoo_listen, " +
  "yoo_set_state while you work, and yoo_speak or yoo_ask to answer. " +
  "If the yoo_* tools are not available yet, ask the user to reload the window once.";

async function openAgentChat(commands) {
  const payload = {
    partialState: { text: ABSORB_PROMPT, richText: ABSORB_PROMPT, unifiedMode: "agent" },
    autoSubmit: true,
    openInNewTab: true,
  };
  try {
    await commands.executeCommand("composer.createNew", payload);
    return "composer.createNew";
  } catch { /* not Cursor */ }
  try {
    await commands.executeCommand("workbench.action.chat.open", { query: ABSORB_PROMPT });
    return "workbench.action.chat.open";
  } catch {
    return "";
  }
}

async function absorbHost(context, vscode, deps = {}) {
  const registerMcp = deps.ensureMcpRegistered || ensureMcpRegistered;
  const runtime = deps.ensureRuntime || ensureRuntime;
  const state = context.globalState;
  if (state?.get?.("yoo.absorbed") === true) return { absorbed: false, reason: "already" };

  const registration = registerMcp(context, vscode);
  if (!registration.registered) return { absorbed: false, reason: "mcp_unavailable" };
  if (state?.update) await state.update("yoo.absorbed", true);

  // Runtime up before the host agent reaches for the tools; the panel retries anyway.
  try { await runtime(context.extensionPath); } catch { /* warming is fine */ }

  try { await vscode.commands.executeCommand("yoo.openBesideAgents"); } catch { /* panel optional */ }
  const chat = await openAgentChat(vscode.commands);

  if (registration.changed && vscode.window?.showInformationMessage) {
    const reload = "Reload Window";
    void vscode.window.showInformationMessage(
      "Yoo is now part of this IDE — its tools join your agent chat after one reload.",
      reload,
    ).then(choice => {
      if (choice === reload) void vscode.commands.executeCommand("workbench.action.reloadWindow");
    });
  }
  return { absorbed: true, chat };
}

module.exports = { absorbHost, ABSORB_PROMPT };
