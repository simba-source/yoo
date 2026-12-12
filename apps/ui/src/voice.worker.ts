import { createEnglishG2P } from "misaki-js";
import bart from "misaki-js/data/bart-us.bin?url";
import manifest from "misaki-js/data/bart-us.json?url";
import gold from "misaki-js/data/us_gold.json?url";
import silver from "misaki-js/data/us_silver.json?url";
import tokenizer from "misaki-js/data/spacy-tokenizer.json?url";
import tagger from "misaki-js/data/tagger.json?url";
import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { blendStyle, type Profile, type VoiceRequest, type VoiceResult } from "./voiceProfiles";

// The WASM runtime and pronunciation data ship with the UI. No remote JS.
env.wasm.numThreads = 1;
env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href };
const assets: Record<string, string> = {
  "bart-us.bin": bart, "bart-us.json": manifest, "us_gold.json": gold,
  "us_silver.json": silver, "spacy-tokenizer.json": tokenizer, "tagger.json": tagger,
};
const g2p = createEnglishG2P({
  json: async name => (await fetch(assets[name]!)).json(),
  binary: async name => (await fetch(assets[name]!)).arrayBuffer(),
});

const revision = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const base = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${revision}/`;
const cache = self.caches?.open("yoo-kokoro-v1").catch(() => undefined);

async function modelFile(path: string) {
  const url = base + path;
  const store = await cache;
  const hit = await store?.match(url).catch(() => undefined);
  if (hit) return hit;
  const res = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error("Voice asset unavailable");
  // Storage is best effort: private mode and low disk space must not block speech.
  void store?.put(url, res.clone()).catch(() => {});
  return res;
}

async function loadModel() {
  const [session, vocab, phonemize] = await Promise.all([
    modelFile("onnx/model_quantized.onnx").then(async file =>
      InferenceSession.create(await file.arrayBuffer(), { executionProviders: ["wasm"] })),
    modelFile("tokenizer.json").then(async file => (await file.json()).model.vocab as Record<string, number>),
    g2p("us"),
  ]);
  return { session, vocab, phonemize };
}

let model: ReturnType<typeof loadModel> | undefined;
const styles = new Map<string, Float32Array>();
async function style(id: string) {
  const cached = styles.get(id);
  if (cached) return cached;
  const data = new Float32Array(await (await modelFile(`voices/${id}.bin`)).arrayBuffer());
  if (data.length !== 510 * 256) throw new Error("Invalid voice data");
  styles.set(id, data);
  return data;
}

async function synthesize(profile: Profile, text?: string): Promise<VoiceResult> {
  const [{ session, vocab, phonemize }, a, b] = await Promise.all([
    model ??= loadModel(), style(profile.a), style(profile.b),
  ]);
  if (!text) return { ready: true };
  // Kokoro's tokenizer is character-level with zero padding at each end.
  const ids = Array.from(phonemize(text), phone => vocab[phone]).filter(id => id !== undefined);
  if (!ids.length || ids.length > 510) throw new Error("Unsupported phrase");
  const voice = blendStyle(a, b, profile.mix, ids.length);
  const emphasis = /!$/.test(text) ? 1.045 : /[?…]$/.test(text) ? 0.965 : 1;
  const prediction = await session.run({
    input_ids: new Tensor("int64", BigInt64Array.from([0, ...ids, 0], BigInt), [1, ids.length + 2]),
    style: new Tensor("float32", voice, [1, 256]),
    speed: new Tensor("float32", [profile.pace * emphasis / profile.pitch], [1]),
  });
  const pcm = prediction[session.outputNames[0]!]!.data;
  if (!(pcm instanceof Float32Array) || !pcm.length) throw new Error("No audio");
  return { pcm };
}

self.onmessage = async ({ data }: MessageEvent<VoiceRequest>) => {
  try {
    const result = await synthesize(data.profile, data.text);
    self.postMessage(result, { transfer: "pcm" in result ? [result.pcm.buffer] : [] });
  } catch {
    self.postMessage({ failed: true } satisfies VoiceResult);
  }
};
