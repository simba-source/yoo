import { useEffect, useRef, useState } from "react";
import { poseForState, type SessionSnapshot, type UiEvent } from "@yoo/protocol";
import type { CallProvider } from "@yoo/providers";
import { createCallVoice, speechRecognitionSupported, VOICES } from "./callVoice";
import { AvatarPicker } from "./AvatarPicker";
import { loadAvatarId, loadAvatarImageUrl, saveAvatarId, saveAvatarImageUrl } from "./avatars";
import { YooAvatar } from "./YooAvatar";

function send(ws: WebSocket | null, event: UiEvent) {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(event));
  return true;
}

/**
 * Debug / fallback browser UI. Primary product surface is the VS Code/Cursor sidebar panel.
 * Keeps WebSocket call controls for automated tests and advanced manual pairing.
 */
export function App() {
  const [view, setView] = useState<SessionSnapshot>();
  const [connection, setConnection] = useState("Connecting…");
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
  const [advanced, setAdvanced] = useState(false);
  const [kind, setKind] = useState<"vscode" | "mcp">("vscode");
  const socket = useRef<WebSocket | null>(null);
  const current = useRef<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const spoken = useRef(new Set<string>());
  const [avatarId, setAvatarId] = useState(loadAvatarId);
  const [avatarImageUrl, setAvatarImageUrl] = useState(loadAvatarImageUrl);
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
          setConnection("Already open · close the IDE sidebar or other tab and reload");
        } else {
          setConnection("Runtime offline · open the Yoo Call panel in the IDE");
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

  useEffect(() => {
    document.documentElement.dataset.theme = "dark";
  }, []);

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
  const mode = agent?.mode === "mcp" ? "Cursor agent" : `Chat · ${agent?.mode}`;
  const support = speechRecognitionSupported();

  return <div className="shell debug">
    <header className="mast">
      <strong className="brand"><span aria-hidden="true"><i/><i/><i/><i/><i/></span>Yoo</strong>
      <div className="lights" role="status">
        <span className={view ? "on" : ""}>{connection}</span>
        <span className={agent ? "on" : ""}>{agent ? mode : "No agent paired"}</span>
      </div>
      <span className="theme synced">Debug UI</span>
    </header>
    <main>
      <section className="studio" aria-label="Companion">
        <YooAvatar state={state} pose={poseForState(state)} avatarId={avatarId}
          avatarImageUrl={avatarImageUrl} talking={talking} viseme={viseme}/>
        <AvatarPicker selected={avatarId} selectedImageUrl={avatarImageUrl} onSelect={(id, imageUrl) => {
          setAvatarId(id);
          setAvatarImageUrl(imageUrl);
          saveAvatarId(id);
          saveAvatarImageUrl(imageUrl);
        }}/>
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
      </section>
      <section className="console">
        <div className="eyebrow">Debug / fallback</div>
        <h1>Use the IDE sidebar<span>.</span></h1>
        <p>
          Primary UX is the <b>Yoo</b> Call panel beside Agents
          (<b>Yoo: Open Beside Agents</b>).
          This browser page is only for diagnostics and legacy pairing.
        </p>
        {!agent ? <>
          <button className="link" onClick={() => setAdvanced(!advanced)}>
            {advanced ? "Hide advanced pairing" : "Advanced: manual pairing code"}
          </button>
          {advanced && <>
            <div className="modes">
              {(["vscode", "mcp"] as const).map(k => <button key={k} aria-pressed={kind === k}
                onClick={() => {
                  if (kind !== k && view?.pairing) send(socket.current, { op: "disconnect" });
                  setKind(k);
                }}>{k === "vscode" ? "VS Code" : "MCP"}</button>)}
            </div>
            {view?.pairing && <div className="pair">
              <small>Single use · expires in 2 minutes</small>
              <output>{view.pairing.code}</output>
            </div>}
            <button className="primary" disabled={!view}
              onClick={() => send(socket.current, { op: "pair", kind })}>
              {view?.pairing ? "Refresh pairing code" : "Get pairing code"} <span>→</span>
            </button>
          </>}
        </> : <>
          <div className="eyebrow">{mode}</div>
          <h2>{agent.workspace}</h2>
          {!callId ? <>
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
