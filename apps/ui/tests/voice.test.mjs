import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { createCallVoice, VOICES } from "../src/callVoice.ts";
import { blendStyle, phrases, profiles } from "../src/voiceProfiles.ts";
import { mouthAt } from "../src/voiceOutput.ts";

// No network, microphone, model weights, wall-clock delays, or real output.
function studio(t) {
  const mics = [], workers = [], sources = [], spoken = [], events = [], status = [], mouths = [];
  const timers = new Map(), frames = new Map();
  let ctx, next = 0;
  class Mic {
    start() { mics.push(this); }
    abort() { this.aborted = true; }
  }
  class Worker {
    requests = [];
    constructor() { workers.push(this); }
    postMessage(data) { this.requests.push(data); }
    terminate() { this.dead = true; }
    reply(data) { this.onmessage({ data }); }
    audio() { this.reply({ pcm: new Float32Array(24_000).fill(0.24, 0, 12_000) }); }
  }
  class AudioContext {
    state = "running";
    currentTime = 0;
    constructor() { ctx = this; }
    createBuffer(_, n, rate) { return { duration: n / rate, getChannelData: () => new Float32Array(n) }; }
    createBufferSource() {
      return {
        playbackRate: {}, connect() {}, disconnect() {},
        start(at) { this.at = at; sources.push(this); },
        stop() { this.stopped = true; },
      };
    }
  }
  const synth = Object.assign(new EventTarget(), {
    voices: [{ lang: "en-US", localService: false }, { lang: "en-US", localService: true }],
    getVoices() { return this.voices; },
    speak(utter) { spoken.push(utter); utter.onstart(); },
    cancel() { this.canceled = true; },
  });
  const mocks = {
    window: { webkitSpeechRecognition: Mic, speechSynthesis: synth }, Worker, AudioContext,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    setTimeout(fn, ms) { timers.set(++next, { fn, ms }); return next; },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(fn) { frames.set(++next, fn); return next; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  for (const [key, mock] of Object.entries(mocks)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: mock });
    t.after(() => {
      if (prior) Object.defineProperty(globalThis, key, prior);
      else delete globalThis[key];
    });
  }
  const voice = createCallVoice({
    onInterim() {},
    onFinal: text => events.push(text),
    onBargeIn: () => events.push("interrupt"),
    onSpeakStart: () => events.push("start"),
    onSpeakBoundary: v => mouths.push(v),
    onSpeakEnd: () => events.push("end"),
    onListenError: () => events.push("error"),
    onStatus: message => status.push(message),
  });
  return {
    voice, events, mouths, status, mics, workers, sources, synth, spoken, frames, timers,
    advance(ms) {
      for (const [id, timer] of [...timers]) {
        if (timer.ms === ms && timers.delete(id)) timer.fn();
      }
    },
    tick(time) {
      ctx.currentTime = time;
      for (const [id, frame] of [...frames]) if (frames.delete(id)) frame();
    },
  };
}

function result(transcript) {
  return { resultIndex: 0, results: { length: 1, item: () => ({ isFinal: true, item: () => ({ transcript }) }) } };
}

test("bounded chunks, non-mutating style interpolation, and PCM mouth levels", () => {
  const line = "All right, I have an idea! " + "Let's consider this next. ".repeat(14);
  const chunks = phrases(line);
  assert.equal(chunks.join(" "), line.trim());
  assert.equal(chunks[0], "All right, I have an idea!");
  assert.ok(chunks.every(c => c.length <= 145));
  const token = "🤖".repeat(200);
  assert.equal(phrases(token).join(""), token);
  const a = new Float32Array(510 * 256).fill(4, 509 * 256);
  assert.equal(blendStyle(a, new Float32Array(a.length), 0.25, 510)[0], 3);
  assert.equal(a.at(-1), 4);
  for (const [index, level] of [0, 0.01, 0.04, 0.08, 0.3].entries()) {
    assert.equal(mouthAt(new Float32Array(720).fill(level), 0), index);
  }
});

test("queue is FIFO, pauses recognition once, rejects stale echo, then resumes once", async t => {
  const { voice, events, mics, workers, sources, advance, mouths, tick } = studio(t);
  voice.unlock();
  assert.equal(workers.length, 0);
  voice.startListen();
  voice.startListen();
  const { onresult, onend } = mics[0];
  onresult(result("my question"));
  voice.speak("first");
  voice.setVoice(VOICES[1].id);
  voice.speak("second");
  assert.equal(mics[0].aborted, true);
  onresult(result("first"));
  onend();
  voice.startListen();
  advance(280);
  assert.equal(mics.length, 1);
  const worker = workers[0];
  worker.reply({ ready: true });
  await flush();
  assert.equal(worker.requests.at(-1).text, "first");
  assert.equal(worker.requests.at(-1).profile.id, VOICES[0].id);
  worker.audio();
  await flush();
  assert.equal(mouths.at(-1), 4);
  tick(0.6);
  assert.equal(mouths.at(-1), 0);
  sources[0].onended();
  await flush();
  assert.equal(worker.requests.at(-1).text, "second");
  assert.equal(worker.requests.at(-1).profile.id, VOICES[1].id);
  worker.audio();
  await flush();
  sources[1].onended();
  await flush();
  advance(280);
  onresult(result("late echo"));
  mics[1].onresult(result("new question"));
  assert.equal(mics.length, 2);
  assert.deepEqual(events, ["my question", "start", "end", "new question"]);
  assert.equal(voice.isSpeaking(), false);
  assert.equal(mouths.at(-1), 0);
});

test("schedules one phrase ahead at playback rate, mute stops both and discards backlog", async t => {
  const { voice, workers, sources, events, mouths, frames, timers, mics, advance } = studio(t);
  voice.startListen();
  voice.speak("This is a complete sentence. " + "Here's some more information for the next step. ".repeat(5));
  voice.speak("must not play");
  const worker = workers[0];
  worker.reply({ ready: true });
  await flush();
  worker.audio();
  await flush();
  worker.audio();
  await flush();
  assert.equal(worker.requests.length, 3);
  assert.equal(sources.length, 2);
  assert.equal(sources[1].at, 1 / profiles[0].pitch);
  voice.stopListen();
  voice.cancelSpeak();
  voice.cancelSpeak();
  advance(280);
  await flush();
  assert.ok(sources.every(source => source.stopped));
  assert.equal(mics.length, 1);
  assert.equal(mouths.at(-1), 0);
  assert.equal(frames.size + timers.size, 0);
  assert.deepEqual(events, ["start", "end"]);
});

test("preview waits for chosen voice, abort terminates cold worker, stale completion cannot resume mic", async t => {
  const { voice, workers, events, sources, mics, advance, spoken } = studio(t);
  voice.startListen();
  voice.setVoice(VOICES[2].id);
  voice.setVoice("invalid");
  voice.preview();
  const worker = workers[0];
  assert.equal(worker.requests[0].profile.id, VOICES[2].id);
  advance(3000);
  await flush();
  assert.equal(spoken.length, 0);
  voice.bargeIn();
  voice.speak("next");
  advance(280);
  await flush();
  assert.ok(worker.dead);
  assert.equal(sources.length, 0);
  assert.equal(workers.length, 2);
  assert.deepEqual(events, ["start", "end", "interrupt", "start"]);
  voice.stopListen();
  voice.cancelSpeak();
  advance(280);
  assert.equal(mics.length, 1);
});

test("slow cold load uses a local voice; next reply uses the warmed model", async t => {
  const { voice, workers, spoken, sources, advance } = studio(t);
  voice.speak("first");
  voice.speak("next");
  advance(3000);
  await flush();
  advance(40);
  assert.equal(spoken[0].text, "first");
  assert.equal(spoken[0].voice.localService, true);
  workers[0].reply({ ready: true });
  spoken[0].onend();
  await flush();
  assert.equal(workers[0].requests.at(-1).text, "next");
  workers[0].audio();
  await flush();
  assert.equal(sources.length, 1);
  voice.cancelSpeak();
});

test("mid-reply failure waits for playing audio, then falls back only for unsaid text", async t => {
  const { voice, workers, spoken, sources, synth, advance, frames, mics } = studio(t);
  voice.startListen();
  voice.speak("I have something to show you! Here it is.");
  const worker = workers[0];
  worker.reply({ ready: true });
  await flush();
  worker.audio();
  await flush();
  worker.onerror();
  await flush();
  advance(40);
  assert.equal(spoken.length, 0);
  sources[0].onended();
  await flush();
  advance(40);
  assert.equal(spoken[0].text, "Here it is.");
  voice.cancelSpeak();
  advance(280);
  assert.ok(synth.canceled);
  assert.equal(frames.size, 0);
  assert.equal(mics.length, 2);
});

test("device mode never uses remote voices; blocked recognition does not retry", async t => {
  const { voice, synth, workers, spoken, mics, advance, events, status } = studio(t);
  voice.startListen();
  const lateEnd = mics[0].onend;
  mics[0].onerror({ error: "not-allowed" });
  lateEnd();
  synth.voices.pop();
  voice.setVoice("device");
  voice.preview();
  await flush();
  advance(280);
  assert.equal(mics.length, 1);
  assert.equal(workers.length + spoken.length, 0);
  assert.match(status.at(-1), /captions/);
  assert.deepEqual(events, ["error", "start", "end"]);
});

test("hangup clears deferred recognition restart and pending device speech", async t => {
  const { voice, spoken, advance, timers, mics } = studio(t);
  voice.startListen();
  mics[0].onend();
  voice.setVoice("device");
  voice.speak("late");
  await flush();
  voice.stopListen();
  voice.cancelSpeak();
  advance(40);
  advance(280);
  assert.equal(spoken.length, 0);
  assert.equal(timers.size, 0);
  assert.equal(mics.length, 1);
});
