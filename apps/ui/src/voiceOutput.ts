import { phrases, profiles, type Profile, type VoiceRequest, type VoiceResult } from "./voiceProfiles";

const SAMPLE_RATE = 24_000;

/** RMS at the actual source playhead, including silence between syllables. */
export function mouthAt(pcm: Float32Array, seconds: number): number {
  const start = Math.floor(seconds * SAMPLE_RATE);
  if (start < 0 || start >= pcm.length) return 0;
  const end = Math.min(pcm.length, start + 720);
  let energy = 0;
  for (let i = start; i < end; i++) energy += pcm[i]! ** 2;
  const level = Math.sqrt(energy / (end - start));
  return level < 0.006 ? 0 : level < 0.025 ? 1 : level < 0.065 ? 2 : level < 0.13 ? 3 : 4;
}

function deviceVoice() {
  return window.speechSynthesis?.getVoices().find(voice => voice.localService && /^en(?:-|$)/i.test(voice.lang));
}

async function waitForVoice(signal: AbortSignal) {
  const synth = window.speechSynthesis;
  const available = deviceVoice();
  if (available || !synth || synth.getVoices().length) return available;
  // Some browsers populate getVoices asynchronously after the first lookup.
  await new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      synth.removeEventListener("voiceschanged", finish);
      resolve();
    };
    const timer = setTimeout(finish, 1200);
    signal.addEventListener("abort", finish, { once: true });
    synth.addEventListener("voiceschanged", finish);
  });
  return deviceVoice();
}

function deviceSpeech(text: string, voice: SpeechSynthesisVoice, signal: AbortSignal,
  mouth: (value: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const utter = new SpeechSynthesisUtterance(text);
    utter.voice = voice;
    utter.lang = voice.lang;
    let frame = 0;
    let settled = false;
    const finish = (error = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearTimeout(delay);
      cancelAnimationFrame(frame);
      signal.removeEventListener("abort", cancel);
      utter.onstart = utter.onboundary = utter.onend = utter.onerror = null;
      if (signal.aborted || error) window.speechSynthesis.cancel();
      if (!signal.aborted) mouth(0);
      if (error) reject(new Error("Device speech failed"));
      else resolve();
    };
    const cancel = () => finish();
    const timeout = setTimeout(() => finish(true), 8_000 + text.length * 180);
    signal.addEventListener("abort", cancel, { once: true });
    // Web Speech doesn't expose PCM. Re-sync a syllable pulse on word events
    // and use the playback clock even on voices with no boundary events.
    let beat = 0;
    utter.onboundary = () => { beat = performance.now(); };
    utter.onstart = () => {
      beat = performance.now();
      const tick = () => {
        if (settled) return;
        mouth(Math.round(4 * Math.abs(Math.sin((performance.now() - beat) * Math.PI / 205))));
        frame = requestAnimationFrame(tick);
      };
      tick();
    };
    utter.onend = () => finish();
    utter.onerror = () => finish(true);
    // Chromium can drop speak() in the same turn as cancel().
    const delay = setTimeout(() => {
      if (settled) return;
      try { window.speechSynthesis.speak(utter); } catch { finish(true); }
    }, 40);
  });
}

function schedule(ctx: AudioContext, pcm: Float32Array, pitch: number, after: number,
  signal: AbortSignal, mouth: (value: number) => void) {
  const buffer = ctx.createBuffer(1, pcm.length, SAMPLE_RATE);
  buffer.getChannelData(0).set(pcm);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = pitch;
  source.connect(ctx.destination);
  const at = Math.max(after, ctx.currentTime);
  source.start(at);
  const done = new Promise<void>(resolve => {
    let frame = 0;
    const tick = () => {
      if (ctx.currentTime >= at) mouth(mouthAt(pcm, (ctx.currentTime - at) * pitch));
      frame = requestAnimationFrame(tick);
    };
    const finish = () => {
      cancelAnimationFrame(frame);
      source.onended = null;
      signal.removeEventListener("abort", finish);
      if (signal.aborted) source.stop();
      source.disconnect();
      if (!signal.aborted) mouth(0);
      resolve();
    };
    source.onended = finish;
    signal.addEventListener("abort", finish, { once: true });
    tick();
  });
  return { done, end: at + buffer.duration / pitch };
}

/** Exactly one outstanding inference. Keep weights hot between utterances. */
function neuralVoice() {
  let worker: Worker | undefined;
  let abort: (() => void) | undefined;
  let warming: Promise<boolean> | undefined;
  let retryAt = 0;

  function request(data: VoiceRequest) {
    return new Promise<VoiceResult>((resolve, reject) => {
      const active = worker ??= new Worker(new URL("./voice.worker.ts", import.meta.url), { type: "module" });
      const timeout = setTimeout(fail, data.text ? 30_000 : 120_000);
      function reset() {
        clearTimeout(timeout);
        active.onerror = active.onmessage = active.onmessageerror = null;
        abort = undefined;
      }
      function fail() {
        reset();
        active.terminate();
        worker = undefined;
        if (data.text) warming = undefined;
        reject(new Error("Voice worker unavailable"));
      }
      abort = fail;
      active.onerror = active.onmessageerror = fail;
      active.onmessage = ({ data: result }: MessageEvent<VoiceResult>) => {
        if ("failed" in result) return fail();
        reset();
        resolve(result);
      };
      try { active.postMessage(data); } catch { fail(); }
    });
  }

  return {
    cancel() {
      if (abort) {
        warming = undefined;
        abort();
      }
    },
    async prepare(profile: Profile, preview: boolean) {
      if (!preview && Date.now() < retryAt) return false;
      retryAt = 0;
      if (!warming) {
        const attempt = request({ profile }).then(() => true, () => {
          if (warming === attempt) {
            warming = undefined;
            retryAt = Date.now() + 60_000;
          }
          return false;
        });
        warming = attempt;
      }
      // A cold download should not block an entire call. Don't switch voices
      // midway through the reply; Preview waits for the actual selected voice.
      if (preview || !deviceVoice()) return warming;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const slow = new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 3000); });
      return Promise.race([warming, slow]).finally(() => clearTimeout(timer));
    },
    async render(profile: Profile, text: string) {
      const result = await request({ profile, text });
      if (!("pcm" in result)) throw new Error("Missing audio");
      return result.pcm;
    },
    failed() { retryAt = Date.now() + 60_000; },
    loading: () => !!abort,
    cold: () => !warming && Date.now() >= retryAt,
  };
}

export function createVoiceOutput(status: (message: string) => void, mouth: (value: number) => void) {
  const neural = neuralVoice();
  let ctx: AudioContext | undefined;
  function unlock() {
    deviceVoice(); // prompt lazy voice enumeration without speaking
    try {
      ctx ??= new AudioContext();
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    } catch { /* device speech still works without Web Audio */ }
  }

  async function play(text: string, id: string, preview: boolean, signal: AbortSignal) {
    unlock();
    const profile = profiles.find(p => p.id === id);
    let ready = false;
    if (profile && ctx) {
      if (neural.cold() || preview) status("Loading local voice · first download about 94 MB plus app assets");
      ready = await neural.prepare(profile, preview);
      if (signal.aborted) return;
    }
    let previous = Promise.resolve();
    let tail = 0;
    for (const phrase of phrases(text)) {
      if (signal.aborted) return;
      if (ready && profile && ctx) {
        try {
          const pcm = await neural.render(profile, phrase);
          if (signal.aborted) return;
          if (ctx.state !== "running") throw new Error("Audio blocked");
          if (!tail) status("");
          if (signal.aborted) return;
          const clip = schedule(ctx, pcm, profile.pitch, tail, signal, mouth);
          // One phrase ahead: keep inference off the critical playback path
          // without scheduling an unbounded amount of audio.
          tail = clip.end;
          await previous;
          previous = clip.done;
          continue;
        } catch {
          if (signal.aborted) return;
          ready = false;
          neural.failed();
        }
      }
      // If inference failed halfway through, finish already-scheduled audio
      // before reading just the remaining phrases with a local device voice.
      await previous;
      if (signal.aborted) return;
      const voice = await waitForVoice(signal);
      if (signal.aborted) return;
      if (!voice) {
        status("No local English voice available. Showing captions only.");
        return;
      }
      status(!profile ? "" : neural.loading()
        ? "Using device speech for this reply while the model loads"
        : "Neural voice unavailable · using device speech");
      await deviceSpeech(phrase, voice, signal, mouth);
    }
    await previous;
  }
  return { play, unlock, cancel: neural.cancel };
}
