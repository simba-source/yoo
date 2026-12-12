"use strict";

const { realpath } = require("node:fs/promises");
const { local, trusted } = require("./editor");
const { pair, Session } = require("./host");
const { copilot } = require("./model");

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

/** Register commands only. Nothing pairs or selects a model on startup. */
function register(context, vscode, connectHost = pair, resolve = realpath) {
  const { window, workspace, commands } = vscode;
  const status = window.createStatusBarItem(vscode.StatusBarAlignment.Left);
  status.command = "yoo.disconnect";
  let session;
  let pending;

  function disconnect() {
    pending = undefined;
    return session?.stop();
  }

  // Only syncs when the real theme APIs exist; offline tests pass a minimal vscode.
  function reportTheme() {
    if (!session || !window.activeColorTheme || !vscode.ColorThemeKind) return;
    session.reportTheme(readTheme(vscode));
  }

  async function connect() {
    if (pending || session) {
      return window.showInformationMessage("Yoo: Disconnect before pairing again.");
    }
    const folders = workspace.workspaceFolders?.filter(f => local(f.uri));
    if (!workspace.isTrusted || vscode.env.remoteName || !folders?.length) {
      return window.showWarningMessage("Yoo requires a trusted local folder in desktop VS Code.");
    }
    const attempt = {};
    pending = attempt;
    let failure = "Yoo could not open this local workspace.";
    try {
      const picked = await window.showQuickPick(
        folders.map(folder => ({ label: folder.name, description: folder.uri.fsPath, folder })),
        { title: "Yoo: Select a trusted folder", placeHolder: "Yoo will see the folder name" },
      );
      if (!picked || pending !== attempt) return;
      const { folder } = picked;
      const root = await resolve(folder.uri.fsPath);
      if (!trusted(vscode, folder) || pending !== attempt) return;
      const choice = await window.showQuickPick([
        { label: "Chat", mode: "chat", detail: "Send call text to Copilot. No editor tools." },
        { label: "Coding", mode: "code", detail: "Ask before sharing the current file and again for a reviewed editor edit." },
      ], { title: "Yoo: Choose how Copilot can help" });
      if (!choice || pending !== attempt) return;
      const { mode } = choice;

      failure = "Yoo needs access to a Copilot model. Check sign-in, consent and organization policy.";
      const models = await vscode.lm.selectChatModels({ vendor: "copilot" });
      if (pending !== attempt) return;
      if (!models.length) return window.showWarningMessage(failure);
      const selected = await window.showQuickPick(
        models.map(model => ({ label: model.name, description: model.id, model })),
        { title: "Yoo: Choose a Copilot model", placeHolder: mode === "code"
          ? "Choose a model that supports tool calls. Copilot usage limits apply."
          : "Copilot usage limits apply." },
      );
      if (!selected || pending !== attempt) return;
      const code = await window.showInputBox({
        title: "Yoo: Connect to 127.0.0.1:7420",
        prompt: `Enter Yoo's one-time code to send ${choice.label} turns to Copilot until disconnected.`,
        password: true, ignoreFocusOut: true,
      });
      if (!code?.trim() || !trusted(vscode, folder) || pending !== attempt) return;
      failure = "Yoo pairing failed. Check the local runtime and get a fresh pairing code for VS Code.";
      const post = await connectHost({ code: code.trim(), workspace: folder.name, mode });
      if (pending !== attempt || !trusted(vscode, folder)) {
        await post({ op: "disconnect" });
        return;
      }

      const answer = copilot(vscode, { folder, root, mode, model: selected.model });
      session = new Session(post, answer, message => {
        session = undefined;
        status.hide();
        if (message) void window.showWarningMessage(message);
      });
      status.text = `$(plug) Yoo: ${choice.label}`;
      status.tooltip = `Disconnect Yoo from ${folder.name} (${selected.model.name})`;
      status.show();
      session.start();
      reportTheme();
    } catch {
      if (pending === attempt) void window.showErrorMessage(failure);
    } finally {
      if (pending === attempt) pending = undefined;
    }
  }

  context.subscriptions.push(
    status,
    commands.registerCommand("yoo.connect", connect),
    commands.registerCommand("yoo.disconnect", disconnect),
    workspace.onDidChangeWorkspaceFolders(disconnect),
  );
  // Live theme sync, registered only when the editor exposes these events.
  if (typeof window.onDidChangeActiveColorTheme === "function") {
    context.subscriptions.push(window.onDidChangeActiveColorTheme(reportTheme));
  }
  if (typeof workspace.onDidChangeConfiguration === "function") {
    context.subscriptions.push(workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration("workbench.colorCustomizations")) reportTheme();
    }));
  }
  return disconnect;
}

let shutdown;
function activate(context) {
  shutdown = register(context, require("vscode"));
}
function deactivate() {
  return shutdown?.();
}

module.exports = { activate, deactivate, register };
