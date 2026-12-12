import { useEffect, useRef, useState } from "react";
import { poseForState, type SessionSnapshot, type UiEvent } from "@yoo/protocol";
import type { CallProvider } from "@yoo/providers";
import { AvatarPicker } from "./AvatarPicker";
import { loadAvatarId, loadAvatarImageUrl, saveAvatarId, saveAvatarImageUrl } from "./avatars";
import { createCallVoice, speechRecognitionSupported, VOICES } from "./callVoice";
import { YooAvatar } from "./YooAvatar";

function send(ws: WebSocket | null, event: UiEvent) {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(event));
  return true;
}

type ThemePref = "auto" | "light" | "dark";
const THEME_KEY = "yoo.theme";
const nextPref: Record<ThemePref, ThemePref> = { auto: "light", light: "dark", dark: "auto" };
function loadThemePref(): ThemePref {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (value === "light" || value === "dark" || value === "auto") return value;
  } catch { /* storage may be blocked */ }
  return "auto";
}

export function App() {
  const [view, setView] = useState<SessionSnapshot>();
  const [connection, setConnection] = useState("Connecting…");
  const [avatar, setAvatar] = useState(loadAvatarId);
  const [image, setImage] = useState(loadAvatarImageUrl);
  const [voiceId, setVoiceId] = useState<string>(VOICES[0]!.id);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");
  const [interim, setInterim] = useState("");
  const [typed, setTyped] = useState("");
  const [mic, setMic] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [talking, setTalking] = useState(false);
  const [viseme, setViseme] = useState(0);
  const [kind, setKind] = useState<"vscode" | "mcp">("vscode");
  const [themePref, setThemePref] = useState<ThemePref>(loadThemePref);
  const [prefersLight, setPrefersLight] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const current = useRef<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const spoken = useRef(new Set<string>());
  const agent = view?.agent;
  const callId = view?.callId;
  const [voice] = useState<CallProvider>(() => createCallVoice({
    onInterim: setInterim,
    onFinal(text) {
      setInterim("");
      if (current.current && text.trim()) {
        send(socket.current, { op: "final", id: crypto.randomUUID(), callId: current.current, text });
      }
    },
    onBargeIn() { setTalking(false); setViseme(0); },
    onSpeakStart() { setPlaying(true); setInterim(""); },
    onSpeakBoundary(level) {
      if (level) setTalking(true);
      setViseme(level);
    },
    onSpeakEnd() { setPlaying(false); setTalking(false); setViseme(0); },
    onStatus: setStatus,
    onListenError(message) { setProblem(`${message} You can also type below.`); setMic(false); },
  }));

  useEffect(() => {
    let stopped = false;
    let retry: number | undefined;
    const clear = () => {
      current.current = null;
      voice.stopListen();
      voice.cancelSpeak();
      setMic(false);
      setTyped("");
      setInterim("");
      setProblem("");
      spoken.current.clear();
    };
    const connect = () => {
      const ws = new WebSocket(`ws://${location.host}/ws`);
      socket.current = ws;
      ws.onmessage = ev => {
        if (stopped) return;
        const message = JSON.parse(String(ev.data)) as { session?: SessionSnapshot; error?: string };
        if (message.error) setProblem(message.error);
        if (!message.session) return;
        const session = message.session;
        if (current.current && !session.callId) clear();
        current.current = session.callId;
        setView(session);
        setConnection("Runtime online");
      };
      ws.onclose = ev => {
        if (stopped) return;
        clear();
        setView(undefined);
        if (ev.code === 4001) {
          setConnection("Already open · close the other tab and reload");
        } else {
          setConnection("Runtime offline · run pnpm start");
          retry = window.setTimeout(connect, 2000);
        }
      };
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      socket.current?.close();
      voice.stopListen();
      voice.cancelSpeak();
    };
  }, [voice]);

  useEffect(() => {
    if (!callId || !mic) return;
    voice.startListen();
    return () => voice.stopListen();
  }, [voice, callId, mic]);

  useEffect(() => {
    if (!callId || callId !== current.current) return;
    for (const line of view?.captions ?? []) {
      if (line.role !== "agent" || spoken.current.has(line.id)) continue;
      spoken.current.add(line.id);
      if (speaker) voice.speak(line.text);
    }
  }, [view, callId, speaker, voice]);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [view?.captions, interim]);

  // Track the OS theme for the standalone (Cursor) path when no editor is driving it.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const update = () => setPrefersLight(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  // A VS Code host pushes its real theme; otherwise approximate from OS + the local toggle.
  const hostTheme = view?.theme ?? null;
  useEffect(() => {
    const root = document.documentElement;
    const light = hostTheme
      ? hostTheme.kind === "light" || hostTheme.kind === "hc-light"
      : themePref === "auto" ? prefersLight : themePref === "light";
    root.dataset.theme = light ? "light" : "dark";
    root.dataset.contrast = hostTheme?.kind.startsWith("hc-") ? "high" : "normal";
    if (hostTheme?.accent) root.style.setProperty("--accent", hostTheme.accent);
    else root.style.removeProperty("--accent");
  }, [hostTheme, themePref, prefersLight]);

  const start = (withMic: boolean) => {
    voice.cancelSpeak();
    voice.unlock();
    setMic(withMic);
    setProblem("");
    send(socket.current, { op: "start" });
  };
  const stop = (op: "hangup" | "cancel") => {
    if (!callId) return;
    if (op === "hangup") {
      current.current = null;
      voice.stopListen();
      setMic(false);
      setProblem("");
      setTyped("");
      spoken.current.clear();
    }
    voice.cancelSpeak();
    setInterim("");
    send(socket.current, { op, callId });
  };
  const working = view?.state === "typing" || view?.state === "mousing";
  const state = talking && !working ? "speaking" : view?.state ?? "idle";
  const mode = agent?.mode === "mcp" ? "MCP · manual" : `Copilot · ${agent?.mode}`;
  const support = speechRecognitionSupported();

  return <div className="shell">
    <header className="mast">
      <strong className="brand"><span aria-hidden="true"><i/><i/><i/><i/><i/></span>Yoo</strong>
      <div className="lights" role="status">
        <span className={view ? "on" : ""}>{connection}</span>
        <span className={agent && agent.mode !== "mcp" ? "on" : ""}>
          {agent ? mode : "No agent paired"}
        </span>
      </div>
      {hostTheme
        ? <span className="theme synced" title="Theme synced from your editor">Matches editor</span>
        : <button className="theme" title="Call UI theme" onClick={() => {
            const next = nextPref[themePref];
            setThemePref(next);
            try { localStorage.setItem(THEME_KEY, next); } catch { /* storage may be blocked */ }
          }}>Theme: {themePref}</button>}
    </header>
    <main>
      <section className="studio" aria-label="Companion">
        <YooAvatar state={state} pose={poseForState(state)} avatarId={avatar}
          avatarImageUrl={image} talking={talking} viseme={viseme}/>
        {!callId && <AvatarPicker selected={avatar} selectedImageUrl={image} onSelect={(id, url) => {
          setAvatar(id); setImage(url); saveAvatarId(id); saveAvatarImageUrl(url);
        }}/>}
        {callId && <div className="controls">
          <button disabled={!support} onClick={() => {
            if (mic) { voice.stopListen(); voice.cancelSpeak(); setInterim(""); }
            setProblem(""); setMic(!mic);
          }}>{mic ? "Mute mic" : "Enable mic"}</button>
          <button onClick={() => {
            if (speaker) voice.cancelSpeak(); else voice.unlock();
            setSpeaker(!speaker);
          }}>{speaker ? "Speaker on" : "Speaker off"}</button>
          <button onClick={() => stop("cancel")}>Interrupt</button>
          <button className="end" onClick={() => stop("hangup")}>Hang up</button>
        </div>}
        {!callId && <div className="sound">
          <label htmlFor="voice">Voice</label>
          <select id="voice" value={voiceId} onChange={e => {
            voice.cancelSpeak(); voice.setVoice(e.target.value); setVoiceId(e.target.value); setStatus("");
          }}>{VOICES.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select>
          <button onClick={() => {
            if (playing) voice.cancelSpeak();
            else { voice.unlock(); voice.preview(); }
          }}>{playing ? "Stop" : "▶ Preview"}</button>
        </div>}
        {status && <p role="status" className="note">{status}</p>}
        {!callId && <p className="note">Neural voice downloads about 94 MB on first use. Web Speech may send microphone audio online.</p>}
      </section>
      <section className="console">
        {!agent ? <>
          <div className="eyebrow">Call setup</div>
          <h1>Talk to your<br/>coding agent<span>.</span></h1>
          <p>Pair a workspace to get replies. Your IDE handles model access and approvals.</p>
          <div className="modes">
            {(["vscode","mcp"] as const).map(k => <button key={k} aria-pressed={kind === k}
              onClick={() => {
                if (kind !== k && view?.pairing) send(socket.current, { op: "disconnect" });
                setKind(k);
              }}>{k === "vscode" ? "VS Code · automatic" : "MCP · manual"}</button>)}
          </div>
          {kind === "vscode" ? <ol>
            <li>From the Yoo folder, run <code>pnpm host</code> and open a trusted project in that VS Code window.</li>
            <li>Run <b>Yoo: Connect</b> from the Command Palette. Choose your workspace and allow Copilot.</li>
            <li>Enter the code in VS Code, then start a call here.</li>
          </ol> : <ol>
            <li>Add <code>apps/mcp/dist/index.js</code> as a Node stdio server in your IDE.</li>
            <li>Ask the agent to use <b>yoo_connect</b> with your code.</li>
            <li>Start a call and ask it to loop <b>yoo_listen</b> → <b>yoo_speak</b>. MCP cannot wake an idle agent.</li>
          </ol>}
          {view?.pairing && <div className="pair">
            <small>Single use · expires in 2 minutes</small>
            <output>{view.pairing.code}</output>
          </div>}
          <button className="primary" disabled={!view}
            onClick={() => send(socket.current, { op: "pair", kind })}>
            {view?.pairing ? "Refresh pairing code" : "Get pairing code"} <span>→</span>
          </button>
        </> : <>
          <div className="eyebrow">{mode}</div>
          <h2>{agent.workspace}</h2>
          {agent.mode === "mcp" && <p>MCP is manual. Your IDE must keep calling yoo_listen and yoo_speak to reply.</p>}
          {!callId ? <>
            <p>{agent.mode === "code" ? "Review file sharing and changes in VS Code." : agent.mode === "chat" ? "Chat only. No file access or edits." : "Check permissions in your IDE."}</p>
            <p>Final speech and typed messages go to this agent. Web Speech may process your microphone audio remotely.</p>
            {support ? <button className="primary" onClick={() => start(true)}>Start voice call <span>→</span></button>
              : <p>For microphone input open this URL in Chrome or Edge.</p>}
            <button onClick={() => start(false)}>Start without mic</button>
            <button className="link" onClick={() => send(socket.current, { op: "disconnect" })}>Disconnect agent</button>
          </> : <>
            <div className="activity">{playing && !talking ? "Preparing voice" : state === "listening" && !mic ? "Mic off" : state}
              {view?.pending ? ` · ${view.pending} pending` : ""}</div>
            <div className="log" role="log" ref={log} aria-label="Call transcript">
              {!view?.captions.length && !interim && <p>{mic ? "Speak or type to begin." : "Type a message to begin."}</p>}
              {view?.captions.map(line => <div key={line.id} className={`line ${line.role}`}>
                <b>{line.role === "agent" ? "Agent" : line.role === "user" ? "You" : "Yoo"}</b>
                {line.text}
              </div>)}
              {interim && <div className="line interim">{interim}</div>}
            </div>
            <form onSubmit={ev => {
              ev.preventDefault();
              if (typed.trim() && send(socket.current, { op: "final", id: crypto.randomUUID(), callId, text: typed })) setTyped("");
            }}>
              <input placeholder="Type a message…" aria-label="Message" maxLength={4000} value={typed}
                onChange={e => setTyped(e.target.value)}/>
              <button className="primary" disabled={!typed.trim()}>Send</button>
            </form>
          </>}
        </>}
        {(problem || view?.notice) && <p className="warn" role="alert">{problem || view?.notice}</p>}
      </section>
    </main>
  </div>;
}
