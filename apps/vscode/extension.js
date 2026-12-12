"use strict";

const { realpath } = require("node:fs/promises");
const { local, trusted } = require("./editor");
const { pair, Session } = require("./host");
const { copilot } = require("./model");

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
