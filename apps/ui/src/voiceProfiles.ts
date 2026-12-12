// Blend within one accent. Pitch is a small playback-rate shift; compensate
// at synthesis time so a brighter timbre needn't mean rushed delivery.
export const profiles = [
  { id: "pip", label: "Pip · bright", a: "af_heart", b: "af_bella", mix: 0.32, pitch: 1.09, pace: 1.04 },
  { id: "bramble", label: "Bramble · playful", a: "am_puck", b: "am_michael", mix: 0.38, pitch: 1.06, pace: 1.01 },
  { id: "glow", label: "Glow · mellow", a: "af_bella", b: "af_heart", mix: 0.22, pitch: 0.97, pace: 0.94 },
] as const;

export type Profile = (typeof profiles)[number];
export const VOICES: { id: string; label: string }[] = [
  ...profiles.map(({ id, label }) => ({ id, label })),
  { id: "device", label: "Device · offline" },
];

export type VoiceRequest = { profile: Profile; text?: string };
export type VoiceResult = { ready: true } | { pcm: Float32Array } | { failed: true };

/** Favor a quick opening clause, then longer phrases for natural prosody. */
export function phrases(text: string): string[] {
  const words = text.trim().split(/\s+/);
  const result: string[] = [];
  let part = "";
  for (let word of words) {
    const limit = result.length ? 145 : 75;
    if (part && part.length + word.length + 1 > limit) {
      result.push(part);
      part = "";
    }
    while (word.length > 145) {
      const end = /[\uD800-\uDBFF]/.test(word[144]!) ? 144 : 145;
      result.push(word.slice(0, end));
      word = word.slice(end);
    }
    part = part ? `${part} ${word}` : word;
    if (part.length >= (result.length ? 75 : 22) && /[.!?,;:…]["'”)]?$/.test(word)) {
      result.push(part);
      part = "";
    }
  }
  if (part) result.push(part);
  return result;
}

export function blendStyle(a: Float32Array, b: Float32Array, mix: number, length: number) {
  const offset = Math.min(509, length) * 256;
  return a.slice(offset, offset + 256).map((value, i) => value * (1 - mix) + b[offset + i]! * mix);
}
