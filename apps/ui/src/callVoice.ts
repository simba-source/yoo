import { createVoiceOutput } from "./voiceOutput";
import { VOICES } from "./voiceProfiles";

export { VOICES };

export type CallVoiceHandlers = {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onBargeIn: () => void;
  onSpeakStart: () => void;
  onSpeakBoundary: (viseme: number) => void;
  onSpeakEnd: () => void;
  onListenError: (message: string) => void;
  onStatus?: (message: string) => void;
};

type RecognitionCtor = new () => SpeechRecognition;

export function speechRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  return typeof Ctor === "function" ? Ctor : null;
}

export function speechRecognitionSupported(): boolean {
  return speechRecognitionCtor() !== null;
}

export function createCallVoice(handlers: CallVoiceHandlers) {
  let recognition: SpeechRecognition | null = null;
  let wantListen = false;
  let restart: ReturnType<typeof setTimeout> | undefined;
  let turn: AbortController | undefined;
  let voiceId = VOICES[0]!.id;
  const queue: { text: string; id: string; preview: boolean }[] = [];
  let viseme = 0;
  const output = createVoiceOutput(message => handlers.onStatus?.(message), value => {
    if (!turn || viseme === value) return;
    viseme = value;
    handlers.onSpeakBoundary(value);
  });

  function pauseMic() {
    clearTimeout(restart);
    restart = undefined;
    const rec = recognition;
    recognition = null;
    if (!rec) return;
    // stop() can still deliver a final transcript. Invalidate the session
    // before abort(), even if the browser fires an event synchronously.
    rec.onend = rec.onerror = rec.onresult = null;
    try { rec.abort(); } catch { /* already ended */ }
    handlers.onInterim("");
  }

  function resumeSoon() {
    if (!wantListen || turn || restart !== undefined) return;
    restart = setTimeout(() => {
      restart = undefined;
      listen();
    }, 280);
  }

  function listen() {
    if (!wantListen || turn || recognition || restart !== undefined) return;
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      wantListen = false;
      handlers.onListenError("This browser doesn't support Web Speech recognition.");
      return;
    }
    let rec: SpeechRecognition;
    try {
      rec = new Ctor();
    } catch {
      wantListen = false;
      handlers.onListenError("This browser could not initialize speech recognition.");
      return;
    }
    recognition = rec;
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";

    rec.onresult = (event: SpeechRecognitionEvent) => {
      if (rec !== recognition || !wantListen || turn) return;
      let interim = "";
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results.item(i);
        const alt = result?.item(0);
        if (!alt) continue;
        if (result.isFinal) finalText += ` ${alt.transcript.trim()}`;
        else interim += ` ${alt.transcript.trim()}`;
      }
      handlers.onInterim(interim.trim());
      if (finalText.trim()) handlers.onFinal(finalText.trim());
    };

    rec.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (rec !== recognition || event.error === "aborted" || event.error === "no-speech") return;
      stopListen();
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        handlers.onListenError("Speech recognition was blocked. Allow microphone access and enable the mic again.");
        return;
      }
      handlers.onListenError(
        event.error === "audio-capture"
          ? "No microphone was found for speech recognition."
          : "Speech recognition is unavailable. Check your connection and enable the mic again.",
      );
    };

    rec.onend = () => {
      if (rec !== recognition) return;
      recognition = null;
      resumeSoon();
    };
    try {
      rec.start();
    } catch {
      stopListen();
      handlers.onListenError("Couldn't start speech recognition. Check microphone permissions.");
    }
  }

  function stopListen() {
    wantListen = false;
    pauseMic();
  }

  function finish() {
    turn = undefined;
    viseme = 0;
    handlers.onSpeakBoundary(0);
    handlers.onSpeakEnd();
    resumeSoon();
  }

  async function drain(signal: AbortSignal) {
    while (!signal.aborted && queue.length) {
      const item = queue.shift()!;
      try {
        await output.play(item.text, item.id, item.preview, signal);
      } catch {
        if (!signal.aborted) handlers.onStatus?.("Playback unavailable. Showing captions only.");
      }
    }
    if (!signal.aborted) finish();
  }

  function enqueue(text: string, preview = false) {
    if (!text.trim()) return;
    queue.push({ text, id: voiceId, preview });
    if (turn) return;
    const current = new AbortController();
    turn = current;
    pauseMic();
    handlers.onSpeakStart();
    void drain(current.signal);
  }

  function cancelSpeak() {
    queue.length = 0;
    output.cancel();
    if (!turn) return;
    turn.abort();
    handlers.onStatus?.("");
    finish();
  }

  return {
    startListen() { wantListen = true; listen(); },
    stopListen,
    speak: (text: string) => enqueue(text),
    cancelSpeak,
    bargeIn() {
      if (!turn) return;
      cancelSpeak();
      handlers.onBargeIn();
    },
    isSpeaking: () => !!turn,
    setVoice(id: string) {
      if (VOICES.some(voice => voice.id === id)) voiceId = id;
    },
    preview: () => enqueue("Hey there! Ready to get started? I have a few ideas.", true),
    unlock: output.unlock,
  };
}
