# Yoo voice

Select a voice and press **Preview** before starting a call. Preview uses a fixed sample, not your microphone or an agent request. No TTS key or account is needed. The presets blend licensed English Kokoro styles, with a small pitch shift and punctuation-sensitive pacing. They are not recordings, imitations of characters or clones of a user.

- **Pip** (default): bright, quick delivery; 68% `af_heart` + 32% `af_bella`.
- **Bramble**: playful, slightly raised pitch; 62% `am_puck` + 38% `am_michael`.
- **Glow**: gentler and slower; 78% `af_bella` + 22% `af_heart`.
- **Device**: skip the neural download. Use an installed English voice that the browser marks [`localService`](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService). The quality and availability depend on the OS/browser. If none is available, use captions; Yoo does not silently select a remote voice.

## Downloads and privacy

The first neural preview or spoken reply starts a module worker. The UI serves ONNX Runtime Web WASM (~15 MB) and Misaki US pronunciation data (~19 MB, both sizes before compression). The worker fetches **about 94 MB** from Hugging Face: the 92.4 MB quantized model, tokenizer and two ~0.52 MB style files. Switching to a different style pair can fetch another ~1 MB. Requests go to `huggingface.co` and its file/CDN redirects, which can see network metadata and requested filenames. Only static assets are requested; the text, generated waveform and mic audio are not sent there. No third-party JavaScript is fetched at runtime.

Inference runs in the browser, using WebAssembly SIMD and Web Audio. The worker reuses the model and styles in memory. It attempts to save only the downloaded assets in the browser's per-origin Cache Storage (`yoo-kokoro-v1`). To remove them, clear that cache and reload. Changing origin, storage limits, private mode or eviction can require another download. Cached neural speech can work offline if the local UI is running and the necessary assets are present. **Device** and typed input avoid relying on either a model download or speech recognition.

Preview waits for the selected neural voice. On a call, if initialization takes over three seconds and there is a local device voice, the current reply uses that voice while the model warms up. Without a local voice, initialization can take up to two minutes. Individual synthesis requests time out after 30 seconds. On failure, only the remaining phrases switch to device speech or captions; Preview can retry immediately. Slow CPUs can leave gaps between phrases. Browser autoplay policy can require another user gesture.

**Microphone recognition is separate and is not guaranteed local.** Yoo uses the browser's [`SpeechRecognition` / `webkitSpeechRecognition`](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) in `en-US`. The browser may send audio to its speech service and may need a network connection. Permission, language and support vary. Use typed input with the mic off to avoid this. Final transcripts or typed messages go through Yoo's runtime to the paired agent; its own provider/network policies still apply. The voice worker never receives microphone audio.

## Call integration

`apps/ui/src/callVoice.ts` exports `VOICES: { id: string; label: string }[]`, `createCallVoice(handlers)`, `speechRecognitionCtor()` and `speechRecognitionSupported()`.

- `setVoice(id)` affects future queued items; unknown IDs are ignored. The first entry is the default. Call `unlock()` from a click/tap to enable Web Audio. It does not download weights. `preview()` enqueues a fixed sample. `speak(text)` enqueues a reply in order without replacing earlier replies.
- `onSpeakStart()` marks a busy turn (including preparation); `onSpeakEnd()` fires once when the queue drains or is cancelled. `isSpeaking()` includes preparation. Optional `onStatus(message)` reports downloads or degradation; an empty string clears the note.
- `onSpeakBoundary(viseme)` receives `0` for closed and `1`–`4` for increasing mouth opening. Web Audio schedules up to one phrase ahead. It samples 30 ms of PCM energy at the pitch-adjusted playback clock, not inference time. Device speech has no PCM, so its clock pulse follows utterance start and word events. These are amplitude poses, not phoneme labels.
- `startListen()` requests continuous recognition. The recognizer is aborted for the whole playback turn, including between chunks; old callbacks are ignored. Listening resumes after a 280 ms echo guard only if still requested. There is no simultaneous voice-triggered interruption. Use Interrupt (`cancelSpeak()` or `bargeIn()`, which also calls `onBargeIn`).
- `stopListen()` disables recognition and clears pending restarts. For mic mute, hangup or teardown, call **`stopListen()` then `cancelSpeak()`**. Cancellation stops current and scheduled audio, cancels pending inference and discards queued replies. For speaker-off alone use `cancelSpeak()` and gate future calls to `speak()` in the UI. `onInterim`, `onFinal` and `onListenError` handle recognition results and failures.

## Sources and redistribution

- [Hexgrad Kokoro-82M model card](https://huggingface.co/hexgrad/Kokoro-82M) and [voice notes](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md): Apache-2.0 model, English styles. The card documents training sources and credits, including Koniwa and SIWIS. Yoo doesn't distribute the training recordings.
- [ONNX Community Kokoro v1.0](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231): Apache-2.0. The pinned revision supplies the q8 graph, character tokenizer and style tables. Yoo interpolates style vectors at inference time without modifying the source files.
- [Misaki JS 0.2.0](https://www.npmjs.com/package/misaki-js/v/0.2.0), Copyright 2026 Crealika, Apache-2.0. JS port of misaki, Copyright hexgrad. Includes US lexicons, a tagger and [Peter Reid's fallback model](https://huggingface.co/PeterReid/graphemes_to_phonemes_en_us) (Apache-2.0), plus spaCy tokenizer rules (MIT). See the package's [NOTICE](https://unpkg.com/misaki-js@0.2.0/NOTICE) and [third-party notices](https://unpkg.com/misaki-js@0.2.0/THIRD_PARTY_NOTICES.md). This path avoids an eSpeak dependency.
- [ONNX Runtime Web 1.31.1](https://www.npmjs.com/package/onnxruntime-web/v/1.31.1), Copyright Microsoft Corporation, MIT. [WASM deployment requirements](https://onnxruntime.ai/docs/tutorials/web/deploy.html). Serve the built `.js`, `.json`, `.bin` and `.wasm` assets from the app origin with correct MIME types.

When redistributing a build, retain the [Apache license](../LICENSE), the above credits, the dependencies' license and notice files (including Misaki's `NOTICE`, `THIRD_PARTY_NOTICES.md` and `licenses/spacy.txt`), and relevant runtime third-party notices. If mirroring model files, preserve their licenses, attribution and modification notices too.

## Verification

Run `pnpm --filter @yoo/ui test:voice`. Deterministic doubles cover recognition, stale callbacks, ordering, fallback, playback clocks, prefetch and cancellation. A second test builds the production worker in memory and runs real Misaki and ONNX Runtime WASM against a tiny identity graph and synthetic style tables, with all fetches intercepted. This checks asset packaging, tensor plumbing and caching without downloading the full model or starting a call. It does not measure real-device latency or evaluate the sound of the full weights.
