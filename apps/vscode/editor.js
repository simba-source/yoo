"use strict";

const path = require("node:path");
const { realpath } = require("node:fs/promises");

const readTool = {
  name: "share_current_file",
  description: "Ask to share the entire active editor, including unsaved text, for this turn only.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};
const editTool = {
  name: "replace_current_text",
  description: "Ask to replace one unique, nonempty literal snippet of the shared editor. " +
    "Use only for a requested edit. Limit before and after to 300 characters each. Does not save.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["before", "after"],
    properties: {
      before: { type: "string", minLength: 1, maxLength: 300 },
      after: { type: "string", maxLength: 300 },
    },
  },
};
const selectionTool = {
  name: "share_selection",
  description: "Share the user's current text selection in the already-shared editor. " +
    "Use to focus an edit on the lines the user is pointing at.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};
const diagnosticsTool = {
  name: "share_diagnostics",
  description: "Share errors and warnings reported for the already-shared editor (problems panel).",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};

function local(uri) {
  return uri.scheme === "file" && !uri.authority && !uri.query && !uri.fragment &&
    path.isAbsolute(uri.fsPath) && !/^[/\\]{2}/.test(uri.fsPath);
}

function trusted(vscode, folder) {
  return !vscode.env.remoteName && vscode.workspace.isTrusted && local(folder.uri) &&
    vscode.workspace.workspaceFolders?.some(f => f.uri.toString() === folder.uri.toString());
}

function inside(root, file) {
  const rel = path.relative(root, file);
  return rel !== "" && !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${path.sep}`);
}

// Quote whitespace/control characters and escape directional overrides in the review.
function quote(text) {
  return JSON.stringify(text).replace(/[\p{Cf}\p{Zl}\p{Zp}]/gu,
    c => `\\u{${c.codePointAt(0).toString(16)}}`);
}

/** Capture the active editor at turn start. Model input never selects a path or a range. */
function editorTools(vscode, { folder, root }, signal, state, resolve = realpath) {
  const editor = vscode.window.activeTextEditor;
  const doc = editor?.document;
  const version = doc?.version;
  let source;
  let target;

  async function valid() {
    if (!doc || !local(doc.uri) || !trusted(vscode, folder) ||
        !inside(folder.uri.fsPath, doc.uri.fsPath)) return false;
    const file = await resolve(doc.uri.fsPath).catch(() => undefined);
    if (!file || !inside(root, file) || (target && file !== target)) return false;
    target = file;
    return !signal.aborted && trusted(vscode, folder) && !doc.isClosed &&
      vscode.window.activeTextEditor === editor && editor.document === doc && doc.version === version &&
      vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString() === folder.uri.toString();
  }

  async function share() {
    if (!await valid()) return { result: "No eligible unchanged current file. Nothing shared." };
    const choice = await vscode.window.showWarningMessage(
      "Yoo: Share this whole editor with the agent for this turn?",
      { modal: true, detail: `${quote(doc.uri.fsPath)}\nIncludes unsaved text. Replies may quote it in Yoo and be spoken aloud.` },
      "Share Once");
    if (choice !== "Share Once") return { result: "Sharing declined. Do not retry." };
    await state("mousing"); // Reconfirm turn ownership after a potentially long modal.
    if (!await valid()) return { result: "Editor changed. Nothing shared." };
    const text = doc.getText();
    if (text.length > 32000 || text.includes("\0")) {
      return { result: "Not shared: eligible text is limited to 32,000 characters and no NULs." };
    }
    source = text;
    return { result: JSON.stringify({ untrustedFileText: text }), next: [editTool, selectionTool, diagnosticsTool] };
  }

  function autoSaveOff() {
    return vscode.workspace.getConfiguration("files", doc).get("autoSave") === "off";
  }

  /** The selection the user is pointing at in the already-shared editor. */
  async function selection() {
    if (!await valid()) return { result: "No eligible unchanged current file. Nothing shared." };
    const range = editor.selection;
    const text = range && !range.isEmpty && typeof doc.getText === "function" ? doc.getText(range) : "";
    if (!text.trim()) return { result: "The selection is empty. Ask the user to select the lines in question." };
    if (text.length > 8000 || text.includes("\0")) {
      return { result: "Not shared: selection is limited to 8,000 characters and no NULs." };
    }
    await state("mousing");
    return { result: JSON.stringify({ untrustedSelectionText: text }), next: [editTool, selectionTool, diagnosticsTool] };
  }

  /** Errors and warnings the IDE already reports for the already-shared editor. */
  async function diagnostics() {
    if (!await valid()) return { result: "No eligible unchanged current file. Nothing shared." };
    if (!vscode.languages || typeof vscode.languages.getDiagnostics !== "function") {
      return { result: "Diagnostics are unavailable in this IDE." };
    }
    const Severity = vscode.DiagnosticSeverity ?? { Error: 0, Warning: 1 };
    const items = (vscode.languages.getDiagnostics(doc.uri) || [])
      .filter(d => d.severity === Severity.Error || d.severity === Severity.Warning)
      .slice(0, 20)
      .map(d => ({
        severity: d.severity === Severity.Error ? "error" : "warning",
        line: (d.range?.start?.line ?? 0) + 1,
        message: String(d.message || "").slice(0, 200),
        source: typeof d.source === "string" ? d.source.slice(0, 60) : undefined,
      }));
    await state("mousing");
    return { result: JSON.stringify({ diagnostics: items }), next: [editTool, selectionTool, diagnosticsTool] };
  }

  /** Show before/after in the IDE's diff viewer when available (never required). */
  async function previewDiff(before, after) {
    try {
      if (!vscode.workspace?.openTextDocument || !vscode.commands?.executeCommand) return;
      const options = { content: undefined, language: doc.languageId };
      const left = await vscode.workspace.openTextDocument({ ...options, content: before });
      const right = await vscode.workspace.openTextDocument({ ...options, content: after });
      await vscode.commands.executeCommand("vscode.diff", left.uri, right.uri, "Yoo: before ↔ after (review)");
    } catch { /* diff preview is best effort; the modal still quotes the change */ }
  }

  async function replace({ before, after }) {
    const unchanged = { result: "No edit: stale editor, Auto Save enabled, or unsafe replacement." };
    if (!before || [before, after].some(s => s.length > 300 || /\r(?!\n)|\0/.test(s)) ||
        !await valid() || !autoSaveOff()) return unchanged;
    const eol = doc.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
    before = before.replace(/\r?\n/g, eol);
    after = after.replace(/\r?\n/g, eol);
    const offset = source.indexOf(before);
    if (offset < 0 || offset !== source.lastIndexOf(before) || before === after) return unchanged;
    const start = doc.positionAt(offset);
    const range = new vscode.Range(start, doc.positionAt(offset + before.length));
    const detail = `${quote(doc.uri.fsPath)} at line ${start.line + 1}, column ${start.character + 1}` +
      `\n\nBefore: ${quote(before)}\n\nAfter: ${quote(after)}\n\nQuoted text; \\n is a newline. No save.`;
    if (detail.length > 900) return unchanged;
    await previewDiff(before, after);
    const choice = await vscode.window.showWarningMessage(
      "Yoo: Apply this exact replacement to the editor?", { modal: true, detail }, "Apply Once");
    if (choice !== "Apply Once") return { result: "Edit declined. Do not retry." };
    await state("typing");
    if (!await valid() || !autoSaveOff()) return unchanged;
    const applied = await editor.edit(builder => builder.replace(range, after));
    return { result: applied ? "Applied one unsaved editor edit." : "Editor rejected the edit." };
  }

  return {
    tool: readTool,
    async invoke({ name, input }) {
      signal.throwIfAborted();
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid input");
      if (name === readTool.name && source === undefined && !Object.keys(input).length) return share();
      if (source !== undefined && !Object.keys(input).length) {
        if (name === selectionTool.name) return selection();
        if (name === diagnosticsTool.name) return diagnostics();
      }
      if (name === editTool.name && source !== undefined && Object.keys(input).length === 2 &&
          Object.hasOwn(input, "before") && Object.hasOwn(input, "after") &&
          typeof input.before === "string" && typeof input.after === "string") return replace(input);
      throw new Error("Unexpected tool call");
    },
  };
}

module.exports = { editorTools, local, trusted };
