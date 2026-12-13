"use strict";

const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const buddy = require("./buddy");
const { startHostListen } = require("./host-listen");

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Compact call-mode webview for the Yoo sidebar (primary + auxiliary). */
class YooPanel {
  constructor(context, vscode, bridge, listen = startHostListen) {
    this.context = context;
    this.vscode = vscode;
    this.bridge = bridge;
    this.listen = listen;
    this.views = new Set();
    this.mic = false;
    this.hostStop = null;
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

  resolveWebviewView(webviewView) {
    this.views.add(webviewView);
    const { webview } = webviewView;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [this.vscode.Uri.joinPath(this.context.extensionUri, "media")],
    };
    webview.html = this.html(webview);
    webview.onDidReceiveMessage(message => void this.onMessage(message));
    webviewView.onDidDispose(() => {
      this.views.delete(webviewView);
      if (this.views.size === 0) {
        this.endHostListen();
        void this.bridge.close();
      }
    });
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
        return;
      }
      if (message?.type === "command") {
        await this.vscode.commands.executeCommand(message.command);
        return;
      }
      if (message?.type === "ui") {
        const event = message.event;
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
    const buddyCss = readFileSync(join(__dirname, "media", "buddy.css"), "utf8");
    const stills = {};
    for (const option of buddy.BUDDIES) {
      stills[option.id] = {};
      for (const [pose, file] of Object.entries(buddy.POSE_FILES)) {
        const uri = this.vscode.Uri.joinPath(this.context.extensionUri, "media", "avatars", option.id, file);
        stills[option.id][pose] = String(webview.asWebviewUri ? webview.asWebviewUri(uri) : uri);
      }
    }
    const choices = buddy.choiceButtons(Object.fromEntries(
      buddy.BUDDIES.map((option) => [option.id, stills[option.id].desk_idle]),
    ));
    const initialSrc = stills[buddy.DEFAULT_ID].desk_idle;
    const stillJson = JSON.stringify(stills).replace(/</g, "\\u003c");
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
      --bg: var(--vscode-sideBar-background, #1a1d23);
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
      --input-border: var(--vscode-input-border, transparent);
      --chip: color-mix(in srgb, var(--vscode-badge-background, #3c4048) 88%, transparent);
      --chip-fg: var(--vscode-badge-foreground, #e8eaed);
      --accent: var(--vscode-focusBorder, #5b9fd4);
      --stage: #1a2940;
      --glow: color-mix(in srgb, var(--accent) 60%, transparent);
      --glow-soft: color-mix(in srgb, var(--accent) 24%, transparent);
      --pip-accent: #84f2d4;
      font: 12.5px/1.45 var(--vscode-font-family, "Segoe UI", system-ui, sans-serif);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 10px 12px 14px; background: var(--bg); color: var(--fg);
      min-height: 100vh; display: flex; flex-direction: column; gap: 10px;
    }
    header {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .brand {
      display: inline-flex; align-items: center; gap: 8px;
      font-weight: 650; letter-spacing: -.02em; font-size: 13px;
    }
    .brand svg { width: 16px; height: 16px; opacity: .9; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
    .chip {
      display: inline-flex; align-items: center; gap: 6px;
      background: var(--chip); color: var(--chip-fg);
      border-radius: 999px; padding: 3px 9px; font-size: 11px; text-transform: capitalize;
      border: 1px solid var(--border);
    }
    .chip .dot {
      width: 7px; height: 7px; border-radius: 50%; background: var(--muted);
      box-shadow: 0 0 0 0 transparent;
    }
    .chip[data-live="true"] .dot {
      background: var(--pip-accent);
      animation: pulse-dot 1.6s ease-out infinite;
    }
    .chip[data-live="call"] .dot { background: #34d399; }
    .chip[data-live="busy"] .dot { background: #fbbf24; }
    @keyframes pulse-dot {
      0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--pip-accent) 55%, transparent); }
      70% { box-shadow: 0 0 0 6px transparent; }
      100% { box-shadow: 0 0 0 0 transparent; }
    }
    .buddy-label {
      text-align: center; color: var(--muted); font-size: 11.5px; margin: 0;
    }
    ${buddyCss}
    .buddy-picker { margin-top: 0; }
    .buddy-picker p:empty { display: none; }
    .buddy-stage > img { object-fit: cover; }
    .buddy-choices .still-thumb {
      display: block; width: 100%; height: 42px; object-fit: cover; border-radius: 8px;
    }
    .buddy-mouth .mouth-v { display: none; }
    .buddy-stage[data-viseme="0"] .mouth-v0,
    .buddy-stage[data-viseme="1"] .mouth-v1,
    .buddy-stage[data-viseme="2"] .mouth-v2,
    .buddy-stage[data-viseme="3"] .mouth-v3,
    .buddy-stage[data-viseme="4"] .mouth-v4 { display: inline; }
    .buddy-think { opacity: 0; transition: opacity 180ms ease; }
    .buddy-stage[data-state="thinking"] .buddy-think { opacity: 1; }
    .buddy-stage .buddy-arm-mouse { display: none; }
    .buddy-stage[data-state="mousing"] .desk-mouse { display: none; }
    .buddy-stage[data-state="mousing"] .buddy-arm-keys { display: none; }
    .buddy-stage[data-state="mousing"] .buddy-arm-mouse { display: inline; }
    @media (prefers-reduced-motion: reduce) {
      .chip .dot { animation: none !important; }
    }
    .meta {
      text-align: center; color: var(--muted); font-size: 11.5px;
      margin: 0; min-height: 1.35em;
    }
    .agent-chip {
      display: inline-flex; align-items: center; gap: 6px; justify-content: center;
      margin: 0 auto; padding: 4px 10px; border-radius: 999px;
      border: 1px solid var(--border); background: color-mix(in srgb, var(--bg) 70%, #000);
      color: var(--muted); font-size: 11px; max-width: 100%;
    }
    .agent-chip strong { color: var(--fg); font-weight: 600; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; }
    button, input {
      font: inherit; border-radius: 8px; border: 1px solid var(--input-border);
      padding: 8px 12px; cursor: pointer;
    }
    button.primary {
      background: var(--btn); color: var(--btn-fg); border: 0; flex: 1; font-weight: 600;
      letter-spacing: -.01em;
    }
    button.secondary { background: var(--btn2); color: var(--btn2-fg); border: 0; }
    button.danger {
      background: color-mix(in srgb, var(--danger) 16%, transparent);
      color: var(--danger); border: 1px solid color-mix(in srgb, var(--danger) 55%, transparent);
      flex: 1; font-weight: 600;
    }
    button:disabled { opacity: .45; cursor: not-allowed; }
    .log {
      flex: 1; min-height: 120px; max-height: 36vh; overflow: auto;
      border: 1px solid var(--border); border-radius: 12px; padding: 10px;
      background: color-mix(in srgb, var(--bg) 88%, #000);
    }
    .line { margin: 0 0 10px; white-space: pre-wrap; }
    .line:last-child { margin-bottom: 0; }
    .line b {
      display: block; font-size: 10px; text-transform: uppercase;
      letter-spacing: .07em; color: var(--accent); margin-bottom: 2px; font-weight: 650;
    }
    .line.user b { color: var(--muted); }
    form { display: flex; gap: 8px; }
    form input {
      flex: 1; background: var(--input-bg); color: var(--input-fg); cursor: text;
      border: 1px solid var(--border);
    }
    .warn { color: var(--danger); font-size: 11.5px; margin: 0; min-height: 1.2em; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <header>
    <div class="brand" title="Yoo Call">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 6h2.2v12H4V6zm4.6 3h2.2v9H8.6V9zm4.6-3h2.2v12h-2.2V6zm4.6 5h2.2v7h-2.2v-7z"/></svg>
      Call
    </div>
    <div class="chips">
      <div class="chip" id="agentChip" data-live="false"><span class="dot"></span><span id="agentLabel">No agent</span></div>
      <div class="chip" id="state" data-live="true"><span class="dot"></span><span id="stateLabel">idle</span></div>
    </div>
  </header>

  <div class="buddy-stage" id="stage" data-state="idle" data-pose="desk_idle" data-talking="false" data-viseme="0" data-kind="still" data-buddy="bear">
    <img class="stage-still" id="stageImg" alt="Bear" draggable="false" src="${initialSrc}"/>
  </div>
  <p class="buddy-label" id="buddyLabel">Bear · Chubby bear</p>
  <section class="buddy-picker" aria-label="Choose your desk buddy">
    <div class="buddy-choices" id="choices">
      ${choices}
      <button class="buddy-upload" id="upload" type="button" aria-describedby="uploadHint">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 16V3M6 9L12 3L18 9M3 15V18Q3 21 6 21H18Q21 21 21 18V15"/>
        </svg>
        <span id="uploadLabel">Upload</span>
      </button>
      <input id="file" type="file" accept="image/png,image/jpeg,image/webp" hidden/>
    </div>
    <div class="buddy-generate">
      <button class="buddy-generate-toggle" id="generate" type="button" aria-expanded="false">Generate</button>
      <form id="generate-form" class="hidden">
        <input id="avatar-prompt" maxlength="240" placeholder="Describe a desk buddy" aria-label="Avatar prompt"/>
        <button class="secondary" type="submit">Generate</button>
      </form>
    </div>
    <div class="buddy-stills hidden" id="stills" role="group" aria-label="Recent uploads"></div>
    <p id="uploadHint">Uploads stay still, without lip sync. PNG, JPEG or WebP up to 8 MB.</p>
    <p id="generate-note" role="status"></p>
    <p id="avatar-error" role="alert"></p>
  </section>

  <p class="meta" id="meta">Connecting to local runtime…</p>
  <div class="agent-chip" id="agentBar"><strong>Agent</strong> <span id="agentDetail">Waiting for connect</span></div>

  <div class="row" id="precall">
    <button class="primary" id="call" disabled>Call</button>
    <button class="secondary" id="connect">Connect agent</button>
  </div>
  <div class="row hidden" id="incall">
    <button class="secondary" id="mute" aria-pressed="false">Unmute</button>
    <button class="secondary" id="interrupt">Interrupt</button>
    <button class="danger" id="hangup">Hang up</button>
  </div>
  <div class="log" id="log" role="log" aria-label="Call captions"></div>
  <form id="compose" class="hidden">
    <input id="typed" maxlength="4000" placeholder="Type a message…" aria-label="Message"/>
    <button class="primary" type="submit">Send</button>
  </form>
  <p class="warn" id="warn"></p>
  <script>${buddySource}</script>
  <script>${micSource}</script>
  <script>
    const vscode = acquireVsCodeApi();
    const YooBuddy = window.YooBuddy;
    const STILLS = ${stillJson};
    const stateEl = document.getElementById("state");
    const stateLabel = document.getElementById("stateLabel");
    const agentChip = document.getElementById("agentChip");
    const agentLabel = document.getElementById("agentLabel");
    const agentDetail = document.getElementById("agentDetail");
    const stage = document.getElementById("stage");
    const prior = vscode.getState() || {};
    let avatarId = typeof prior.avatarId === "string" ? prior.avatarId : YooBuddy.DEFAULT_ID;
    let avatarImageUrl = YooBuddy.isRasterUrl(prior.avatarImageUrl) ? prior.avatarImageUrl : undefined;
    let customs = Array.isArray(prior.customs)
      ? prior.customs.filter((item) => item && typeof item.id === "string" && typeof item.name === "string" && YooBuddy.isRasterUrl(item.imageUrl)).slice(0, 8)
      : [];
    let draftPrompt = typeof prior.prompt === "string" ? prior.prompt.slice(0, 240) : "";
    if (!YooBuddy.BUDDIES.some((buddy) => buddy.id === avatarId) && !String(avatarId).startsWith("custom-")) avatarId = YooBuddy.DEFAULT_ID;
    if (String(avatarId).startsWith("custom-") && !avatarImageUrl) avatarId = "pip";
    let talking = false;
    let talkTimer = null;
    let shownStill = "";
    const meta = document.getElementById("meta");
    const log = document.getElementById("log");
    const warn = document.getElementById("warn");
    const precall = document.getElementById("precall");
    const incall = document.getElementById("incall");
    const compose = document.getElementById("compose");
    const callBtn = document.getElementById("call");
    const muteBtn = document.getElementById("mute");
    let session = null;
    let connecting = false;
    const spoken = new Set();
    const SpeechCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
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
    });

    function ui(event) { vscode.postMessage({ type: "ui", event }); }

    function escape(text) {
      return String(text).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    }

    function persistAvatar() {
      try { vscode.setState({ avatarId, avatarImageUrl, customs, prompt: draftPrompt }); }
      catch { /* selection still applies for this session */ }
    }
    function setViseme(n) {
      stage.dataset.viseme = String(n);
      const mouth = stage.querySelector(".buddy-mouth");
      if (mouth) mouth.setAttribute("data-viseme", String(n));
    }
    function applyPresence() {
      const callId = session?.callId;
      const state = session?.state || "idle";
      const presence = !callId ? "idle" : (talking && state !== "typing" && state !== "mousing" ? "speaking" : state);
      stage.dataset.state = presence;
      stage.dataset.pose = YooBuddy.poseForState(presence);
    }
    function setTalking(on) {
      if (talkTimer) { clearInterval(talkTimer); talkTimer = null; }
      talking = Boolean(on) && stage.dataset.kind !== "still";
      stage.dataset.talking = talking ? "true" : "false";
      if (!talking) { setViseme(0); applyPresence(); return; }
      let v = 1;
      setViseme(v);
      talkTimer = setInterval(() => {
        v = v >= 4 ? 1 : v + 1;
        setViseme(v);
      }, 140);
      applyPresence();
    }
    function poseSrc(id) {
      const pack = STILLS[id] || STILLS[YooBuddy.DEFAULT_ID];
      const pose = stage.dataset.pose || "desk_idle";
      return pack[pose] || pack.desk_idle;
    }
    function paintBuddy() {
      const still = YooBuddy.isRasterUrl(avatarImageUrl) ? avatarImageUrl : "";
      const builtin = YooBuddy.buddyById(still ? YooBuddy.DEFAULT_ID : avatarId);
      const custom = customs.find((item) => item.id === avatarId);
      const src = still || poseSrc(builtin.id);
      let img = stage.querySelector("img.stage-still");
      if (!img) {
        stage.replaceChildren();
        img = document.createElement("img");
        img.className = "stage-still";
        img.draggable = false;
        stage.appendChild(img);
      }
      if (img.getAttribute("src") !== src) img.setAttribute("src", src);
      img.alt = still ? ((custom && custom.name) || "Upload") : builtin.name;
      shownStill = src;
      stage.dataset.kind = "still";
      stage.dataset.buddy = still ? avatarId : builtin.id;
      document.getElementById("buddyLabel").textContent = still
        ? ((custom && custom.name) || "Upload")
        : builtin.name + " · " + builtin.description;
      const pressed = still ? "" : builtin.id;
      for (const btn of document.querySelectorAll("[data-buddy]")) {
        btn.setAttribute("aria-pressed", btn.dataset.buddy === pressed ? "true" : "false");
      }
      applyPresence();
    }
    function renderCustoms() {
      const row = document.getElementById("stills");
      row.replaceChildren();
      row.classList.toggle("hidden", customs.length === 0);
      for (const item of customs) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.custom = item.id;
        btn.setAttribute("aria-pressed", item.id === avatarId ? "true" : "false");
        const img = document.createElement("img");
        img.alt = "";
        img.draggable = false;
        img.src = item.imageUrl;
        const span = document.createElement("span");
        span.textContent = item.name;
        btn.append(img, span);
        btn.addEventListener("click", () => selectAvatar(item.id, item.imageUrl));
        row.appendChild(btn);
      }
    }
    function selectAvatar(id, imageUrl) {
      avatarId = id;
      avatarImageUrl = YooBuddy.isRasterUrl(imageUrl) ? imageUrl : undefined;
      if (!avatarImageUrl && String(id).startsWith("custom-")) {
        const found = customs.find((item) => item.id === id);
        avatarImageUrl = found && found.imageUrl;
      }
      if (!String(id).startsWith("custom-")) avatarImageUrl = undefined;
      document.getElementById("avatar-error").textContent = "";
      persistAvatar();
      paintBuddy();
      renderCustoms();
    }

    function render() {
      const agent = session?.agent;
      const callId = session?.callId;
      const state = session?.state || "idle";
      const liveState = callId ? state : (agent ? "ready" : "idle");
      stateLabel.textContent = liveState;
      stateEl.dataset.live = callId ? (state === "listening" ? "call" : "busy") : (agent ? "true" : "false");
      if (!callId && talking) setTalking(false);
      else applyPresence();
      paintBuddy();

      if (agent && connecting && !callId) {
        connecting = false;
        ui({ op: "start" });
      } else if (agent) connecting = false;
      const kind = !agent ? "" : agent.mode === "mcp" ? "Cursor agent" : agent.mode === "code" ? "Coding" : "Chat";
      if (!session) {
        meta.textContent = "Starting local runtime…";
        agentLabel.textContent = "Offline";
        agentChip.dataset.live = "false";
        agentDetail.textContent = "Waiting for runtime";
      } else if (agent) {
        meta.textContent = callId ? "In call · speak or type below" : "Ready · press Call";
        agentLabel.textContent = kind;
        agentChip.dataset.live = "true";
        agentDetail.textContent = agent.workspace + " · " + kind;
      } else if (connecting) {
        meta.textContent = "Asking the agent chat to connect…";
        agentLabel.textContent = "Connecting";
        agentChip.dataset.live = "true";
        agentDetail.textContent = "No pairing code. This chat attaches with yoo_connect.";
      } else {
        meta.textContent = "Pick a companion, then press Call";
        agentLabel.textContent = "No agent";
        agentChip.dataset.live = "false";
        agentDetail.textContent = "Press Call to connect this chat";
      }

      callBtn.disabled = !session || !!callId;
      precall.classList.toggle("hidden", !!callId);
      incall.classList.toggle("hidden", !callId);
      compose.classList.toggle("hidden", !callId);
      warn.textContent = session?.notice || yooMic.blockedReason();
      const captions = session?.captions || [];
      log.innerHTML = captions.length
        ? captions.map(line => \`<p class="line \${line.role}"><b>\${line.role === "agent" ? "Agent" : line.role === "user" ? "You" : "Yoo"}</b>\${escape(line.text)}</p>\`).join("")
        : \`<p class="line"><b>Yoo</b>\${callId ? "Speak or type to begin." : "Pick a companion, then press Call. This panel sits beside your agent chat."}</p>\`;
      log.scrollTop = log.scrollHeight;
      if (window.speechSynthesis && callId) {
        for (const line of captions) {
          if (line.role !== "agent" || spoken.has(line.id)) continue;
          spoken.add(line.id);
          const u = new SpeechSynthesisUtterance(line.text);
          u.onstart = () => setTalking(true);
          u.onend = () => setTalking(false);
          u.onerror = () => setTalking(false);
          window.speechSynthesis.speak(u);
        }
      }
      if (!callId) { spoken.clear(); window.speechSynthesis?.cancel(); }
      yooMic.noteCall(callId || null);
    }

    document.getElementById("choices").addEventListener("click", (ev) => {
      const btn = ev.target.closest && ev.target.closest("[data-buddy]");
      if (!btn) return;
      document.getElementById("generate-note").textContent = "";
      selectAvatar(btn.dataset.buddy);
    });
    const uploadBtn = document.getElementById("upload");
    const fileInput = document.getElementById("file");
    uploadBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      uploadBtn.disabled = true;
      document.getElementById("uploadLabel").textContent = "Saving…";
      document.getElementById("avatar-error").textContent = "";
      try {
        const imageUrl = await YooBuddy.readStill(file);
        const id = "custom-" + Date.now().toString(36);
        const rawName = String(file.name || "Upload").replace(/\\.[^.]+$/, "");
        const name = rawName || "Upload";
        customs = [{ id, name, imageUrl }].concat(customs.filter((item) => item.imageUrl !== imageUrl)).slice(0, 8);
        document.getElementById("generate-note").textContent = "";
        selectAvatar(id, imageUrl);
      } catch (err) {
        document.getElementById("avatar-error").textContent = err && err.message ? err.message : String(err);
      } finally {
        uploadBtn.disabled = false;
        document.getElementById("uploadLabel").textContent = "Upload";
      }
    });
    const generateBtn = document.getElementById("generate");
    const generateForm = document.getElementById("generate-form");
    const promptInput = document.getElementById("avatar-prompt");
    promptInput.value = draftPrompt;
    generateBtn.addEventListener("click", () => {
      const hidden = generateForm.classList.toggle("hidden");
      generateBtn.setAttribute("aria-expanded", hidden ? "false" : "true");
    });
    generateForm.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const text = promptInput.value.trim().slice(0, 240);
      if (!text) return;
      draftPrompt = text;
      const match = YooBuddy.buddyMatchingPrompt(text);
      const note = document.getElementById("generate-note");
      if (match) {
        const picked = YooBuddy.buddyById(match);
        selectAvatar(match);
        note.textContent = YooBuddy.GENERATE_NOTE + " Showing " + picked.name + ".";
      } else {
        persistAvatar();
        note.textContent = YooBuddy.GENERATE_NOTE;
      }
    });

    document.getElementById("call").onclick = () => {
      window.speechSynthesis?.cancel();
      setTalking(false);
      if (!session?.agent) {
        connecting = true;
        render();
        vscode.postMessage({ type: "command", command: "yoo.connect" });
        return;
      }
      ui({ op: "start" });
    };
    document.getElementById("connect").onclick = () => vscode.postMessage({ type: "command", command: "yoo.connect" });
    document.getElementById("hangup").onclick = () => {
      yooMic.mute();
      if (session?.callId) ui({ op: "hangup", callId: session.callId });
    };
    document.getElementById("interrupt").onclick = () => {
      window.speechSynthesis?.cancel();
      setTalking(false);
      if (session?.callId) ui({ op: "cancel", callId: session.callId });
    };
    muteBtn.onclick = () => { void yooMic.toggle(); };
    compose.onsubmit = (ev) => {
      ev.preventDefault();
      const input = document.getElementById("typed");
      const text = input.value.trim();
      if (!text || !session?.callId) return;
      ui({ op: "final", callId: session.callId, id: crypto.randomUUID(), text });
      input.value = "";
    };
    window.addEventListener("message", (ev) => {
      const msg = ev.data;
      if (msg?.type === "session") { session = msg.session; render(); }
      if (msg?.type === "mic-state") yooMic.onHostState(msg);
      if (msg?.type === "status") { warn.textContent = msg.text || yooMic.blockedReason(); }
    });
    paintBuddy();
    renderCustoms();
    vscode.postMessage({ type: "ready" });
    render();
  </script>
</body>
</html>`;
  }
}

module.exports = { YooPanel, escapeHtml };
