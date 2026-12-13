"use strict";

const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const buddy = require("./buddy");
const { detectAgents } = require("./agents");
const { startHostListen } = require("./host-listen");
const { listWindowsVoices, speakWindows } = require("./voices");

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Call column beside the agent chat. One webview panel, not a sidebar view. */
class YooPanel {
  constructor(context, vscode, bridge, listen = startHostListen, hooks = {}) {
    this.context = context;
    this.vscode = vscode;
    this.bridge = bridge;
    this.listen = listen;
    this.hooks = hooks || {};
    this.views = new Set();
    this.editor = null;
    this.mic = false;
    this.hostStop = null;
    this.speaker = null;
  }

  dispose() {
    this.cancelSpeak();
    this.endHostListen();
    try { this.editor?.dispose(); } catch { /* already disposed */ }
    this.editor = null;
  }

  cancelSpeak() {
    try { this.speaker?.stop(); } catch { /* already exited */ }
    this.speaker = null;
  }

  speak(text, voice) {
    this.cancelSpeak();
    const handle = speakWindows(text, voice);
    this.speaker = handle;
    void handle.done.finally(() => {
      if (this.speaker === handle) this.speaker = null;
      this.post({ type: "spoken" });
    });
  }

  /** Editor column to the right of the active editor, beside the agent chat. */
  async reveal() {
    const column = this.vscode.ViewColumn?.Beside ?? -2;
    if (this.editor) {
      try {
        this.editor.reveal(column, false);
        return this.editor;
      } catch { this.editor = null; }
    }
    const create = this.vscode.window?.createWebviewPanel;
    if (typeof create !== "function") return null;
    const editor = create.call(this.vscode.window, "yoo.call", "Yoo Call", column, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [this.vscode.Uri.joinPath(this.context.extensionUri, "media")],
    });
    this.editor = editor;
    this.attachWebview(editor);
    return editor;
  }

  endHostListen() {
    this.hostStop?.();
    this.hostStop = null;
  }

  /** One recognizer for every Call view. Final text is a runtime turn (`yoo_listen`). */
  beginHostListen() {
    this.endHostListen();
    let open = true;
    let timer;
    const finish = () => {
      open = false;
      clearTimeout(timer);
      this.hostStop = null;
    };
    const handle = this.listen({
      onReady: () => {
        if (!open) return;
        clearTimeout(timer);
        this.post({ type: "mic-state", live: true });
      },
      onError: (reason) => {
        if (!open) return;
        finish();
        this.post({ type: "mic-state", live: false, reason: reason || "Microphone is blocked." });
      },
      onFinal: (text) => {
        if (!open) return;
        const callId = this.bridge.session?.callId;
        const spoken = typeof text === "string" ? text.trim() : "";
        if (!callId || !spoken) return;
        void this.bridge.send({
          op: "final", callId, id: randomUUID(), text: spoken.slice(0, 4000),
        }).catch((error) => {
          this.showStatus(error.message || "Could not send speech.");
        });
      },
    });
    timer = setTimeout(() => {
      if (!open) return;
      finish();
      try { handle.stop(); } catch { /* already stopped */ }
      this.post({ type: "mic-state", live: false, reason: "Microphone did not start." });
    }, 8000);
    this.hostStop = () => {
      if (!open) return;
      finish();
      handle.stop();
    };
  }

  attachWebview(host) {
    this.views.add(host);
    const { webview } = host;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [this.vscode.Uri.joinPath(this.context.extensionUri, "media")],
    };
    webview.html = this.html(webview);
    webview.onDidReceiveMessage(message => void this.onMessage(message));
    if (typeof host.onDidDispose === "function") {
      host.onDidDispose(() => {
        this.views.delete(host);
        if (this.editor === host) this.editor = null;
        if (this.views.size === 0) {
          this.endHostListen();
          this.cancelSpeak();
          void this.bridge.close();
        }
      });
    }
  }

  resolveWebviewView(webviewView) {
    this.attachWebview(webviewView);
    void this.bridge.ensureOpen().catch(error => {
      this.post({ type: "status", text: error.message || "Yoo runtime unavailable. Reopen this panel." });
    });
  }

  post(message) {
    for (const view of this.views) void view.webview.postMessage(message);
  }

  showSession(session) {
    this.post({ type: "session", session });
  }

  showStatus(text) {
    this.post({ type: "status", text });
  }

  async onMessage(message) {
    try {
      if (message?.type === "ready") {
        this.showSession(this.bridge.session);
        try {
          const agents = await detectAgents(this.vscode);
          this.post({
            type: "agents",
            agents: agents.map(({ id, name, kind }) => ({ id, name, kind })),
          });
        } catch { /* the call button still tries the Cursor chat */ }
        try {
          const voices = await listWindowsVoices();
          this.post({ type: "voices", voices });
        } catch { /* the webview speech list still works */ }
        return;
      }
      if (message?.type === "prefs") {
        const update = this.context.globalState?.update;
        if (typeof update === "function") {
          const avatarId = typeof message.avatarId === "string" ? message.avatarId.slice(0, 40) : "";
          const voice = typeof message.voice === "string" ? message.voice.slice(0, 160) : "";
          if (avatarId) void update.call(this.context.globalState, "yoo.avatarId", avatarId);
          void update.call(this.context.globalState, "yoo.voice", voice);
          void update.call(this.context.globalState, "yoo.handsfree", message.handsfree === true);
        }
        return;
      }
      if (message?.type === "speak") {
        this.speak(message.text, message.voice);
        return;
      }
      if (message?.type === "connect-agent") {
        await this.hooks.connectAgent?.(typeof message.agentId === "string" ? message.agentId : "");
        return;
      }
      if (message?.type === "command") {
        await this.vscode.commands.executeCommand(message.command);
        return;
      }
      if (message?.type === "ui") {
        const event = message.event;
        if (event?.op === "hangup" || event?.op === "cancel") this.cancelSpeak();
        if (event?.op === "final" && !event.id) event.id = randomUUID();
        await this.bridge.send(event);
        return;
      }
      if (message?.type === "mic") {
        const host = Boolean(message.enabled) && message.capture === "host";
        const wasHost = Boolean(this.hostStop);
        this.mic = host;
        if (host) this.beginHostListen();
        else this.endHostListen();
        if (!host && wasHost && !message.enabled) this.post({ type: "mic-state", live: false });
        return;
      }
    } catch (error) {
      this.showStatus(error.message || "Yoo panel action failed.");
    }
  }

  html(webview) {
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src ${webview.cspSource} 'unsafe-inline'`,
      `img-src ${webview.cspSource} data:`,
    ].join("; ");
    const buddySource = readFileSync(join(__dirname, "buddy.js"), "utf8").replace(/<\/(script)/gi, "<\\/$1");
    const micSource = readFileSync(join(__dirname, "mic-client.js"), "utf8").replace(/<\/(script)/gi, "<\\/$1");
    const stills = {};
    for (const option of buddy.BUDDIES) {
      stills[option.id] = {};
      for (const [pose, file] of Object.entries(buddy.POSE_FILES)) {
        const uri = this.vscode.Uri.joinPath(this.context.extensionUri, "media", "avatars", option.id, file);
        stills[option.id][pose] = String(webview.asWebviewUri ? webview.asWebviewUri(uri) : uri);
      }
    }
    const storedAvatar = this.context.globalState?.get?.("yoo.avatarId");
    const storedVoice = this.context.globalState?.get?.("yoo.voice");
    const saved = {
      avatarId: buddy.BUDDIES.some((option) => option.id === storedAvatar) ? storedAvatar : buddy.DEFAULT_ID,
      voice: typeof storedVoice === "string" ? storedVoice.slice(0, 160) : "",
      handsfree: this.context.globalState?.get?.("yoo.handsfree") === true,
    };
    const choices = buddy.choiceButtons(Object.fromEntries(
      buddy.BUDDIES.map((option) => [option.id, stills[option.id].desk_idle]),
    ));
    const initial = buddy.buddyById(saved.avatarId);
    const initialSrc = stills[initial.id].desk_idle;
    const stillJson = JSON.stringify(stills).replace(/</g, "\\u003c");
    const savedJson = JSON.stringify(saved).replace(/</g, "\\u003c");
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta http-equiv="Content-Security-Policy" content="${csp}"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>Yoo Call</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: var(--vscode-editor-background, #1a1d23);
      --fg: var(--vscode-foreground, #e8eaed);
      --muted: var(--vscode-descriptionForeground, #9aa0a6);
      --border: color-mix(in srgb, var(--vscode-panel-border, #3c4048) 80%, transparent);
      --btn: var(--vscode-button-background, #3b82f6);
      --btn-fg: var(--vscode-button-foreground, #fff);
      --btn2: var(--vscode-button-secondaryBackground, #2d3139);
      --btn2-fg: var(--vscode-button-secondaryForeground, #e8eaed);
      --danger: var(--vscode-inputValidation-errorBorder, #f07178);
      --input-bg: var(--vscode-input-background, #252830);
      --input-fg: var(--vscode-input-foreground, #e8eaed);
      --chip: color-mix(in srgb, var(--vscode-badge-background, #3c4048) 88%, transparent);
      --accent: var(--vscode-focusBorder, #5b9fd4);
      --stage: #141820;
      --glow: color-mix(in srgb, var(--accent) 55%, transparent);
      font: 13px/1.45 var(--vscode-font-family, "Segoe UI", system-ui, sans-serif);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; background: var(--bg); color: var(--fg);
      min-height: 100vh; display: flex; justify-content: center;
    }
    .card {
      width: min(420px, 100%); min-height: 100vh;
      display: flex; flex-direction: column; gap: 12px;
      padding: 16px 16px 18px;
    }
    header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .brand { font-weight: 650; letter-spacing: -.02em; }
    .chip {
      display: inline-flex; align-items: center; gap: 6px;
      border: 1px solid var(--border); border-radius: 999px;
      padding: 3px 10px; color: var(--muted); font-size: 11px;
    }
    .chip .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); }
    .chip[data-live="true"] .dot { background: #34d399; }
    .stage {
      position: relative; width: 100%; aspect-ratio: 4 / 5;
      border-radius: 22px; overflow: hidden; background: var(--stage);
      box-shadow: 0 18px 50px -28px var(--glow);
    }
    body[data-mode="call"] .stage { flex: 1; min-height: 240px; aspect-ratio: auto; }
    .stage img { width: 100%; height: 100%; object-fit: cover; object-position: center 18%; display: block; }
    .stage[data-talking="true"] { box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 70%, transparent), 0 18px 50px -20px var(--glow); }
    .who { margin: 0; text-align: center; color: var(--muted); font-size: 12px; }
    .who strong { color: var(--fg); font-weight: 650; }
    h2 { margin: 0; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); font-weight: 650; }
    .choices { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .buddy-choice {
      display: flex; flex-direction: column; gap: 4px; align-items: center;
      padding: 6px; border-radius: 12px; border: 1px solid var(--border);
      background: transparent; color: var(--fg); cursor: pointer; font: inherit;
    }
    .buddy-choice[aria-pressed="true"] { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
    .buddy-choice .still-thumb { width: 100%; height: 52px; object-fit: cover; border-radius: 8px; }
    .buddy-choice span { font-size: 11px; }
    .field { display: flex; flex-direction: column; gap: 6px; color: var(--muted); font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
    select, input {
      font: 13px/1.4 var(--vscode-font-family, "Segoe UI", system-ui, sans-serif);
      text-transform: none; letter-spacing: 0; color: var(--input-fg);
      background: var(--input-bg); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;
    }
    #agents { display: flex; flex-direction: column; gap: 6px; }
    #agents label {
      display: flex; align-items: center; gap: 8px;
      border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;
      text-transform: none; letter-spacing: 0; color: var(--fg); font-size: 13px;
    }
    #agents p { margin: 0; color: var(--muted); text-transform: none; letter-spacing: 0; font-size: 12px; }
    button.primary, button.danger, button.ghost {
      font: inherit; border-radius: 12px; padding: 10px 14px; cursor: pointer; font-weight: 650;
    }
    button.primary { background: var(--btn); color: var(--btn-fg); border: 0; width: 100%; }
    button.danger {
      background: color-mix(in srgb, var(--danger) 18%, transparent);
      color: var(--danger); border: 1px solid color-mix(in srgb, var(--danger) 55%, transparent); flex: 1;
    }
    button.ghost { background: var(--btn2); color: var(--btn2-fg); border: 0; flex: 1; }
    button:disabled { opacity: .45; cursor: not-allowed; }
    .row { display: flex; gap: 8px; }
    .log {
      flex: 1; min-height: 72px; max-height: 28vh; overflow: auto;
      border: 1px solid var(--border); border-radius: 12px; padding: 10px;
    }
    .line { margin: 0 0 8px; white-space: pre-wrap; }
    .line b { display: block; font-size: 10px; letter-spacing: .07em; text-transform: uppercase; color: var(--accent); }
    .line.user b { color: var(--muted); }
    form { display: flex; gap: 8px; }
    form input { flex: 1; }
    .warn { color: var(--danger); min-height: 1.2em; margin: 0; font-size: 12px; }
    .hint { margin: 0; color: var(--muted); font-size: 12px; text-align: center; }
    body[data-mode="setup"] #incall, body[data-mode="setup"] #compose { display: none; }
    body[data-mode="call"] #setup { display: none; }
  </style>
</head>
<body data-mode="setup">
  <div class="card">
    <header>
      <div class="brand">Yoo Call</div>
      <div class="chip" id="agentChip" data-live="false"><span class="dot"></span><span id="agentLabel">No agent</span></div>
    </header>
    <div class="stage" id="stage" data-state="idle" data-pose="desk_idle" data-talking="false" data-buddy="${initial.id}">
      <img class="stage-still" id="stageImg" alt="${escapeHtml(initial.name)}" draggable="false" src="${initialSrc}"/>
    </div>
    <p class="who" id="buddyLabel"><strong>${escapeHtml(initial.name)}</strong> · ${escapeHtml(initial.description)}</p>
    <section id="setup" aria-label="Choose an avatar">
      <h2>Avatar</h2>
      <div class="choices" id="choices">${choices}</div>
      <label class="field">Voice
        <select id="voice" aria-label="Voice"></select>
      </label>
      <h2>Agent</h2>
      <div id="agents" role="radiogroup" aria-label="Agent"></div>
      <button type="button" class="primary" id="call" disabled>Call to Agent</button>
      <button type="button" class="ghost" id="wake" aria-pressed="false" title="Listen for &quot;Hey Yoo&quot; while the panel is open">Hands-free</button>
      <p class="hint" id="meta">Starting local runtime…</p>
    </section>
    <div class="row" id="incall">
      <button type="button" class="ghost" aria-pressed="false" id="mute">Unmute</button>
      <button type="button" class="danger" id="hangup">Hang up</button>
    </div>
    <div class="log" id="log" role="log" aria-label="Call captions"></div>
    <form id="compose">
      <input id="typed" maxlength="4000" placeholder="Type a line…" aria-label="Message"/>
      <button class="primary" type="submit">Send</button>
    </form>
    <p class="warn" id="warn"></p>
  </div>
  <script>${buddySource}</script>
  <script>${micSource}</script>
  <script>
    const vscode = acquireVsCodeApi();
    const YooBuddy = window.YooBuddy;
    const STILLS = ${stillJson};
    const SAVED = ${savedJson};
    const stage = document.getElementById("stage");
    const agentChip = document.getElementById("agentChip");
    const agentLabel = document.getElementById("agentLabel");
    const meta = document.getElementById("meta");
    const log = document.getElementById("log");
    const warn = document.getElementById("warn");
    const callBtn = document.getElementById("call");
    const muteBtn = document.getElementById("mute");
    const voiceSelect = document.getElementById("voice");
    let avatarId = SAVED.avatarId || YooBuddy.DEFAULT_ID;
    let voiceId = typeof SAVED.voice === "string" ? SAVED.voice : "";
    let hostVoices = [];
    let agents = [];
    let selectedAgent = "cursor";
    let session = null;
    let connecting = false;
    let talking = false;
    let hostSpeech = false;
    let handsfree = SAVED.handsfree === true;
    let wakeText = "";
    const spoken = new Set();
    const SpeechCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;

    function ui(event) { vscode.postMessage({ type: "ui", event }); }

    function sendWakeText() {
      const callId = session && session.callId;
      const text = wakeText;
      wakeText = "";
      if (callId && text) ui({ op: "final", callId: callId, id: crypto.randomUUID(), text: text });
    }

    const yooMic = window.YooMic.createPanelMic({
      post: (message) => vscode.postMessage(message),
      button: muteBtn,
      warn,
      speechCtor: typeof SpeechCtor === "function" ? SpeechCtor : null,
      getUserMedia: (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function")
        ? (constraints) => navigator.mediaDevices.getUserMedia(constraints)
        : null,
      uuid: () => {
        if (window.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
        const tail = Math.random().toString(16).slice(2).padEnd(12, "0").slice(0, 12);
        return "00000000-0000-4000-8000-" + tail;
      },
      wake: {
        onWake: (remainder) => {
          wakeText = remainder || "";
          if (session && session.callId) {
            sendWakeText();
            return;
          }
          if (session && session.agent) {
            ui({ op: "start" });
            return;
          }
          connecting = true;
          render();
          vscode.postMessage({ type: "connect-agent", agentId: selectedAgent });
        },
        onError: () => {
          handsfree = false;
          paintWake();
          persist();
        },
      },
    });

    const wakeBtn = document.getElementById("wake");
    function paintWake() {
      if (!wakeBtn) return;
      wakeBtn.setAttribute("aria-pressed", handsfree ? "true" : "false");
      wakeBtn.textContent = handsfree ? "Hands-free on" : "Hands-free";
    }

    function persist() {
      try { vscode.setState({ avatarId: avatarId, voice: voiceId, handsfree: handsfree }); }
      catch (err) { /* webview state is optional */ }
      vscode.postMessage({ type: "prefs", avatarId: avatarId, voice: voiceId, handsfree: handsfree });
    }

    function presenceNow() {
      const callId = session && session.callId;
      const state = (session && session.state) || "idle";
      if (!callId) return "idle";
      if (talking) return "speaking";
      if (state === "thinking" || state === "typing" || state === "mousing") return state;
      if (yooMic.snapshot().live) return "listening";
      return state;
    }

    function applyPresence() {
      const presence = presenceNow();
      stage.dataset.state = presence;
      stage.dataset.pose = YooBuddy.poseForState(presence);
    }

    function setTalking(on) {
      talking = Boolean(on);
      stage.dataset.talking = talking ? "true" : "false";
      applyPresence();
      paintBuddy();
    }

    function poseSrc(id) {
      const pack = STILLS[id] || STILLS[YooBuddy.DEFAULT_ID];
      const pose = stage.dataset.pose || "desk_idle";
      return pack[pose] || pack.desk_idle;
    }

    function paintBuddy() {
      const builtin = YooBuddy.buddyById(avatarId);
      const src = poseSrc(builtin.id);
      const img = document.getElementById("stageImg");
      if (img.getAttribute("src") !== src) img.setAttribute("src", src);
      img.alt = builtin.name;
      stage.dataset.buddy = builtin.id;
      document.getElementById("buddyLabel").textContent = "";
      const strong = document.createElement("strong");
      strong.textContent = builtin.name;
      document.getElementById("buddyLabel").append(strong, document.createTextNode(" · " + builtin.description));
      for (const btn of document.querySelectorAll("[data-buddy]")) {
        btn.setAttribute("aria-pressed", btn.dataset.buddy === builtin.id ? "true" : "false");
      }
    }

    function selectAvatar(id) {
      if (!YooBuddy.BUDDIES.some((buddy) => buddy.id === id)) id = YooBuddy.DEFAULT_ID;
      avatarId = id;
      persist();
      applyPresence();
      paintBuddy();
    }

    function allVoices() {
      const list = [];
      const seen = new Set();
      const synth = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
      for (const voice of synth) {
        const id = voice.voiceURI || voice.name;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        list.push({ id: id, name: voice.name, lang: voice.lang || "" });
      }
      for (const name of hostVoices) {
        if (!name || seen.has(name)) continue;
        seen.add(name);
        list.push({ id: name, name: name, lang: "" });
      }
      return list;
    }

    function fillVoices() {
      const list = allVoices();
      const previous = voiceId;
      voiceSelect.replaceChildren();
      if (!list.length) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "No speech voices found";
        voiceSelect.append(option);
        voiceSelect.disabled = true;
        return;
      }
      voiceSelect.disabled = false;
      const savedOk = list.some((voice) => voice.id === previous);
      if (!savedOk) {
        const english = list.find((voice) => /^en/i.test(voice.lang) || /english/i.test(voice.name));
        voiceId = (english || list[0]).id;
      }
      for (const voice of list) {
        const option = document.createElement("option");
        option.value = voice.id;
        option.textContent = voice.lang ? (voice.name + " · " + voice.lang) : voice.name;
        if (voice.id === voiceId) option.selected = true;
        voiceSelect.append(option);
      }
    }

    function renderAgents() {
      const root = document.getElementById("agents");
      root.replaceChildren();
      if (!agents.length) {
        const note = document.createElement("p");
        note.textContent = "Looking for an IDE agent…";
        root.append(note);
        return;
      }
      if (!agents.some((agent) => agent.id === selectedAgent)) selectedAgent = agents[0].id;
      for (const agent of agents) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "radio";
        input.name = "agent";
        input.value = agent.id;
        input.checked = agent.id === selectedAgent;
        input.addEventListener("change", () => {
          selectedAgent = agent.id;
          render();
        });
        const span = document.createElement("span");
        span.textContent = agent.name;
        label.append(input, span);
        root.append(label);
      }
    }

    function addLine(role, text) {
      const p = document.createElement("p");
      p.className = "line" + (role === "user" ? " user" : "");
      const b = document.createElement("b");
      b.textContent = role === "agent" ? "Agent" : role === "user" ? "You" : "Yoo";
      p.append(b, document.createTextNode(text));
      log.append(p);
    }

    function speakLine(text) {
      const list = allVoices();
      const picked = list.find((voice) => voice.id === voiceId) || list[0];
      const synthVoices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
      const synth = synthVoices.find((voice) => (voice.voiceURI || voice.name) === (picked && picked.id));
      if (synth && window.speechSynthesis) {
        hostSpeech = false;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = synth;
        if (synth.lang) utterance.lang = synth.lang;
        utterance.onstart = () => setTalking(true);
        utterance.onend = () => setTalking(false);
        utterance.onerror = () => setTalking(false);
        window.speechSynthesis.speak(utterance);
        return;
      }
      hostSpeech = true;
      setTalking(true);
      vscode.postMessage({ type: "speak", text: text, voice: picked ? picked.name : "" });
    }

    function render() {
      const agent = session && session.agent;
      const callId = session && session.callId;
      const state = (session && session.state) || "idle";
      document.body.dataset.mode = callId ? "call" : "setup";
      const pickedAgent = agents.find((item) => item.id === selectedAgent);
      const kind = !agent ? "" : agent.mode === "mcp" ? "Cursor agent" : (pickedAgent ? pickedAgent.name : "Chat model");
      agentLabel.textContent = agent ? kind : (pickedAgent ? pickedAgent.name : "No agent");
      agentChip.dataset.live = agent ? "true" : "false";
      if (!callId && talking) setTalking(false);
      else applyPresence();
      paintBuddy();
      if (agent && connecting && !callId) {
        connecting = false;
        ui({ op: "start" });
      } else if (agent) connecting = false;
      if (!session) meta.textContent = "Starting local runtime…";
      else if (agent) meta.textContent = callId ? "In call" : "Connected · press Call to Agent";
      else if (connecting) meta.textContent = "Asking the agent chat to connect…";
      else meta.textContent = "Pick an avatar and a voice, then call your agent.";
      callBtn.disabled = !session || !!callId || connecting;
      warn.textContent = (session && session.notice) || yooMic.blockedReason();
      const captions = (session && session.captions) || [];
      log.replaceChildren();
      if (!captions.length) addLine("yoo", callId ? "Speak, or type a line." : "This call sits beside your agent chat.");
      else captions.forEach((line) => addLine(line.role, line.text));
      log.scrollTop = log.scrollHeight;
      if (callId) {
        for (const line of captions) {
          if (line.role !== "agent" || spoken.has(line.id)) continue;
          spoken.add(line.id);
          speakLine(line.text);
        }
      } else {
        spoken.clear();
        if (window.speechSynthesis) window.speechSynthesis.cancel();
      }
      yooMic.noteCall(callId || null);
      if (callId) sendWakeText();
    }

    document.getElementById("choices").addEventListener("click", (ev) => {
      const btn = ev.target.closest && ev.target.closest("[data-buddy]");
      if (!btn) return;
      selectAvatar(btn.dataset.buddy);
    });
    voiceSelect.addEventListener("change", () => {
      voiceId = voiceSelect.value;
      persist();
    });
    callBtn.onclick = () => {
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      setTalking(false);
      if (!session || !session.agent) {
        connecting = true;
        render();
        vscode.postMessage({ type: "connect-agent", agentId: selectedAgent });
        return;
      }
      ui({ op: "start" });
    };
    document.getElementById("hangup").onclick = () => {
      yooMic.mute();
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      setTalking(false);
      if (session && session.callId) ui({ op: "hangup", callId: session.callId });
    };
    muteBtn.onclick = () => {
      void yooMic.toggle().then(() => { applyPresence(); paintBuddy(); });
    };
    wakeBtn.onclick = () => {
      handsfree = !handsfree;
      handsfree = yooMic.setWake(handsfree);
      paintWake();
      persist();
    };
    document.getElementById("compose").onsubmit = (ev) => {
      ev.preventDefault();
      const input = document.getElementById("typed");
      const text = input.value.trim();
      if (!text || !session || !session.callId) return;
      ui({ op: "final", callId: session.callId, id: crypto.randomUUID(), text: text });
      input.value = "";
    };
    window.addEventListener("message", (ev) => {
      const msg = ev.data;
      if (msg && msg.type === "session") { session = msg.session; render(); }
      if (msg && msg.type === "mic-state") {
        yooMic.onHostState(msg);
        applyPresence();
        paintBuddy();
      }
      if (msg && msg.type === "status") warn.textContent = msg.text || yooMic.blockedReason();
      if (msg && msg.type === "agents" && Array.isArray(msg.agents)) {
        agents = msg.agents.filter((agent) => agent && typeof agent.id === "string" && typeof agent.name === "string");
        renderAgents();
        render();
      }
      if (msg && msg.type === "voices" && Array.isArray(msg.voices)) {
        hostVoices = msg.voices.filter((name) => typeof name === "string");
        fillVoices();
      }
      if (msg && msg.type === "spoken" && hostSpeech) {
        hostSpeech = false;
        setTalking(false);
      }
    });
    if (window.speechSynthesis) {
      window.speechSynthesis.addEventListener("voiceschanged", fillVoices);
    }
    fillVoices();
    renderAgents();
    selectAvatar(avatarId);
    paintWake();
    if (handsfree) handsfree = yooMic.setWake(true);
    paintWake();
    vscode.postMessage({ type: "ready" });
    render();
  </script>
</body>
</html>`;
  }
}

module.exports = { YooPanel, escapeHtml };
