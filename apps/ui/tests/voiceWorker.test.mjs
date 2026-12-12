import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { build } from "vite";
import { profiles } from "../src/voiceProfiles.ts";

// Tiny ONNX opset 13 test fixture: Identity(style) -> waveform. Same three
// input names/types as Kokoro; no model download or generated speech.
const identity = Buffer.from(
  "CAhCAhANOo4BChsKBXN0eWxlEgh3YXZlZm9ybSIISWRlbnRpdHkSBXZvaWNlWhwKCWlucHV0X2lkcxIPCg0IBxIJCgIIAQoDEgFuWhgKBXN0eWxlEg8KDQgBEgkKAggBCgMIgAJaEwoFc3BlZWQSCgoICAESBAoCCAFiGwoId2F2ZWZvcm0SDwoNCAESCQoCCAEKAwiAAg==",
  "base64",
);

test("production worker loads local Misaki and real WASM, blends styles and reuses cache", async () => {
  const { output } = await build({
    logLevel: "silent",
    build: { write: false, rollupOptions: { input: "src/callVoice.ts", preserveEntrySignatures: "strict" } },
  });
  const worker = output.find(f => f.fileName.includes("voice.worker"));
  const assets = new Map(output.map(f => ["/" + f.fileName, f.source]));
  const store = new Map();
  const downloads = [];
  async function fetch(url) {
    const { pathname, hostname } = new URL(url, "https://app.test");
    if (hostname === "app.test") {
      assert.ok(assets.has(pathname), pathname);
      return new Response(assets.get(pathname), { headers: { "content-type":
        pathname.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } });
    }
    downloads.push(url);
    assert.equal(hostname, "huggingface.co");
    if (pathname.endsWith("model_quantized.onnx")) return new Response(identity);
    if (pathname.endsWith("tokenizer.json")) return Response.json({ model: { vocab: { "!": 5 } } });
    return new Response(new Float32Array(510 * 256).fill(pathname.endsWith("af_heart.bin") ? 1 : 0));
  }
  for (let run = 0; run < 2; run++) {
    let result;
    const scope = {
      location: new URL("https://app.test/" + worker.fileName), fetch,
      caches: { open: async () => ({
        match: async url => store.get(url)?.clone(),
        put: async (url, res) => store.set(url, res),
      }) },
      postMessage: data => { result = data; },
      console, URL, TextEncoder, TextDecoder, Response, Request, Headers, performance, setTimeout, clearTimeout,
      ArrayBuffer, Uint8Array, Float32Array, BigInt64Array, WebAssembly, structuredClone,
    };
    scope.self = scope;
    // vm.Script isn't an ES module; give the in-memory bundle its worker URL.
    vm.runInNewContext(worker.source.replaceAll("import.meta.url", "self.location.href"), scope);
    await scope.onmessage({ data: { profile: profiles[0], text: "Hello, world!" } });
    assert.equal(result.pcm?.length, 256);
    assert.ok(Math.abs(result.pcm[0] - (1 - profiles[0].mix)) < 1e-6);
    assert.equal(downloads.length, 4);
  }
});
