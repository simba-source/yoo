"use strict";

const { existsSync, unlinkSync } = require("node:fs");
const { join } = require("node:path");
const { realpath } = require("node:fs/promises");
const { local, trusted } = require("./editor");
const { pair, Session } = require("./host");
const { PanelBridge } = require("./bridge");
const { YooPanel } = require("./panel");
const { copilot } = require("./model");

/** Agents / make-it-happen set YOO_AUTO_OPEN or drop .yoo-auto-open next to the extension. */
function shouldAutoOpenPanel(vscode, extensionPath) {
  if (process.env.YOO_AUTO_OPEN === "1") return true;
  try {
    if (vscode.workspace.getConfiguration("yoo").get("autoOpenPanel") === true) return true;
  } catch { /* configuration API may be unavailable in tests */ }
  if (typeof extensionPath !== "string" || !extensionPath) return false;
  const marker = join(extensionPath, ".yoo-auto-open");
  if (!existsSync(marker)) return false;
  try { unlinkSync(marker); } catch { /* best-effort one-shot */ }
  return true;
}

/** Theme colors the extension host can actually see are limited, so accent is best effort. */
const ACCENT_KEYS = ["focusBorder", "activityBar.activeBorder", "button.background", "progressBar.background"];

/** A webview inherits the full theme; the extension host only reliably knows the kind. */
function readTheme(vscode) {
  const Kind = vscode.ColorThemeKind ?? {};
  const kinds = {
    [Kind.Light]: "light", [Kind.Dark]: "dark",
    [Kind.HighContrast]: "hc-dark", [Kind.HighContrastLight]: "hc-light",
  };
  const kind = kinds[vscode.window.activeColorTheme?.kind] ?? "dark";
  let accent = null;
  try {
    const custom = vscode.workspace.getConfiguration("workbench").get("colorCustomizations");
    if (custom && typeof custom === "object") {
      for (const key of ACCENT_KEYS) {
        const value = custom[key];
        if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) { accent = value; break; }
      }
    }
  } catch { /* colorCustomizations is optional and user-controlled. */ }
  return { kind, accent };
}

/**
 * Register the Yoo sidebar (activity bar + auxiliary/secondary sidebar), call commands,
 * and an optional IDE chat-model host. Pairing codes are not required when the panel owns /ui.
 */
function register(context, vscode, connectHost = pair, resolve = realpath, Bridge = PanelBridge) {
  const { window, workspace, commands } = vscode;
  const status = window.createStatusBarItem(vscode.StatusBarAlignment.Left);
  status.command = "yoo.openBesideAgents";
  status.text = "$(device-camera-video) Yoo";
  status.tooltip = "Open Yoo Call beside Agents";
  status.show();

  let session;
  let pending;
  const bridge = new Bridge({
    extensionPath: context.extensionPath,
    onSession: snap => panel?.showSession(snap),
    onStatus: text => panel?.showStatus(text),
  });
  const panel = new YooPanel(context, vscode, bridge);

  function disconnect() {
    pending = undefined;
    return session?.stop();
  }

  function reportTheme() {
    if (!session || !window.activeColorTheme || !vscode.ColorThemeKind) return;
    session.reportTheme(readTheme(vscode));
  }

  /** Prefer auxiliary/secondary sidebar (Agents side); fall back to activity-bar Call. */
  async function focusPanel(preferAux = true) {
    if (preferAux) {
      try { await commands.executeCommand("workbench.action.focusAuxiliaryBar"); } catch { /* optional */ }
      try {
        await commands.executeCommand("yoo.panel.aux.focus");
        return "aux";
      } catch { /* older IDE or contribution ignored */ }
    }
    await commands.executeCommand("yoo.panel.focus");
    return "primary";
  }

  async function openPanel() {
    await focusPanel(true);
    try {
      await bridge.ensureOpen();
    } catch (error) {
      // Soft status only — never instruct the user to run pnpm.
      void window.showWarningMessage(error.message || "Yoo runtime unavailable. Reopen the Call panel.");
    }
  }

  async function openBesideAgents() {
    await focusPanel(true);
    try {
      await bridge.ensureOpen();
    } catch (error) {
      void window.showWarningMessage(error.message || "Yoo runtime unavailable. Reopen the Call panel.");
    }
  }

  async function startCall() {
    await openBesideAgents();
    if (!bridge.session?.agent) {
      return window.showInformationMessage(
        "Connect the agent chat first. Press Call in the Yoo panel, or ask this chat to call yoo_connect with an empty code.",
      );
    }
    if (bridge.session.callId) return;
    await bridge.send({ op: "start" });
  }

  async function hangUp() {
    const callId = bridge.session?.callId;
    if (!callId) return;
    await bridge.send({ op: "hangup", callId });
  }

  /** Ask the open IDE agent chat to attach. No pairing code. */
  const agentPrompt = "The Yoo Call panel is open beside Agents and owns the local call UI. " +
    "Call the yoo_connect tool with an empty code (no pairing code). " +
    "Then keep the call going with yoo_listen, yoo_set_state while you work, and yoo_speak to answer.";

  async function openAgentChat() {
    const payload = {
      partialState: { text: agentPrompt, richText: agentPrompt, unifiedMode: "agent" },
      autoSubmit: true,
      openInNewTab: true,
    };
    try {
      await commands.executeCommand("composer.createNew", payload);
      return "composer.createNew";
    } catch { /* older IDE builds */ }
    try {
      await commands.executeCommand("workbench.action.chat.open", { query: agentPrompt });
      return "workbench.action.chat.open";
    } catch {
      return "";
    }
  }

  async function connect() {
    if (pending) return;
    if (session) {
      return window.showInformationMessage("Yoo: Disconnect before connecting again.");
    }
    const folders = workspace.workspaceFolders?.filter(f => local(f.uri));
    if (!workspace.isTrusted || vscode.env.remoteName || !folders?.length) {
      return window.showWarningMessage("Yoo requires a trusted local folder in desktop VS Code / Cursor.");
    }
    const attempt = {};
    pending = attempt;
    let failure = "Yoo could not open this local workspace.";
    try {
      await openBesideAgents();
      let models = [];
      try {
        models = await vscode.lm.selectChatModels({ vendor: "copilot" });
      } catch {
        models = [];
      }
      if (!models.length) {
        try { models = await vscode.lm.selectChatModels(); } catch { models = []; }
      }
      if (pending !== attempt) return;
      // Cursor has no in-extension chat model. The panel already owns /ui, so the
      // agent chat can attach with an empty yoo_connect. Do not ask for a code.
      if (!models.length) {
        const opened = await openAgentChat();
        if (!opened && pending === attempt) {
          void window.showInformationMessage(
            "Yoo is ready beside Agents. Ask this chat to call yoo_connect with an empty code.",
          );
        }
        return;
      }
      const picked = await window.showQuickPick(
        folders.map(folder => ({ label: folder.name, description: folder.uri.fsPath, folder })),
        { title: "Yoo: Select a trusted folder", placeHolder: "Yoo will see the folder name" },
      );
      if (!picked || pending !== attempt) return;
      const { folder } = picked;
      const root = await resolve(folder.uri.fsPath);
      if (!trusted(vscode, folder) || pending !== attempt) return;
      const choice = await window.showQuickPick([
        { label: "Chat", mode: "chat", detail: "Send call text to the selected chat model. No editor tools." },
        { label: "Coding", mode: "code", detail: "Ask before sharing the current file and again for a reviewed editor edit." },
      ], { title: "Yoo: Choose how the chat model can help" });
      if (!choice || pending !== attempt) return;
      const { mode } = choice;

      const selected = await window.showQuickPick(
        models.map(model => ({ label: model.name, description: model.id, model })),
        { title: "Yoo: Choose a chat model", placeHolder: mode === "code"
          ? "Choose a model that supports tool calls."
          : "The model answers the call. It does not replace the agent chat." },
      );
      if (!selected || pending !== attempt) return;

      failure = "Yoo could not attach to the local runtime. Reopen the Call panel and try again.";
      let post;
      try {
        post = await bridge.attach({ workspace: folder.name, mode });
      } catch {
        const code = await window.showInputBox({
          title: "Yoo: Connect to 127.0.0.1:7420",
          prompt: "Auto-attach failed. Enter a one-time pairing code from the debug UI if you still use one.",
          password: true, ignoreFocusOut: true,
        });
        if (!code?.trim() || !trusted(vscode, folder) || pending !== attempt) return;
        post = await connectHost({ code: code.trim(), workspace: folder.name, mode });
      }
      if (pending !== attempt || !trusted(vscode, folder)) {
        await post({ op: "disconnect" });
        return;
      }

      const answer = copilot(vscode, { folder, root, mode, model: selected.model });
      session = new Session(post, answer, message => {
        session = undefined;
        status.text = "$(device-camera-video) Yoo";
        status.tooltip = "Open Yoo Call beside Agents";
        if (message) void window.showWarningMessage(message);
      });
      status.text = `$(device-camera-video) Yoo: ${choice.label}`;
      status.tooltip = `Yoo attached to ${folder.name} (${selected.model.name}) · click to open panel`;
      status.command = "yoo.openBesideAgents";
      session.start();
      reportTheme();
      void window.showInformationMessage("Yoo connected. Press Call in the sidebar to start.");
    } catch {
      if (pending === attempt) void window.showErrorMessage(failure);
    } finally {
      if (pending === attempt) pending = undefined;
    }
  }

  const webviewOpts = { webviewOptions: { retainContextWhenHidden: true } };
  context.subscriptions.push(
    status,
    window.registerWebviewViewProvider("yoo.panel", panel, webviewOpts),
    window.registerWebviewViewProvider("yoo.panel.aux", panel, webviewOpts),
    commands.registerCommand("yoo.openPanel", openPanel),
    commands.registerCommand("yoo.openBesideAgents", openBesideAgents),
    commands.registerCommand("yoo.startCall", startCall),
    commands.registerCommand("yoo.hangup", hangUp),
    commands.registerCommand("yoo.connect", connect),
    commands.registerCommand("yoo.disconnect", async () => {
      await disconnect();
      await bridge.close();
    }),
    workspace.onDidChangeWorkspaceFolders(() => void disconnect()),
    { dispose: () => void bridge.close() },
  );
  if (typeof window.onDidChangeActiveColorTheme === "function") {
    context.subscriptions.push(window.onDidChangeActiveColorTheme(reportTheme));
  }
  if (typeof workspace.onDidChangeConfiguration === "function") {
    context.subscriptions.push(workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration("workbench.colorCustomizations")) reportTheme();
    }));
  }
  if (shouldAutoOpenPanel(vscode, context.extensionPath)) {
    setTimeout(() => { void openBesideAgents(); }, 400);
  }
  return async () => {
    await disconnect();
    await bridge.close();
  };
}

let shutdown;
function activate(context) {
  shutdown = register(context, require("vscode"));
}
function deactivate() {
  return shutdown?.();
}

module.exports = { activate, deactivate, register };
