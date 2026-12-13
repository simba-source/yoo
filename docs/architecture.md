# Why Yoo needs an active host

The prototype appended a caption in React and synchronized whole snapshots. There was no consumer unless an agent explicitly invoked an MCP tool. Worse, listening took the current caption IDs as a baseline, ignoring speech that arrived just before the tool call. An old snapshot could overwrite a new answer.

The [MCP tool specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) describes model-controlled tools. Serving a tool is not a trigger for an idle model. Yoo supports two distinct consumers:

- **VS Code**: a user-invoked command selects Copilot via [the Language Model API](https://code.visualstudio.com/api/extension-guides/ai/language-model). The extension polls the local call, submits turns through `sendRequest`, processes streamed text and optionally handles reviewed editor tools. It cancels the model token when a turn goes away. See [the adapter design](vscode.md).
- **MCP**: a stdio server translates listen/reply tools into the same queue protocol. The IDE agent owns the loop and its own native tools. There is no always-on background inference in the MCP server.

## Boundaries

`apps/runtime` owns call state. The **primary Call UI** is `apps/vscode`’s sidebar webview, which claims the UI over `POST /ui` (host-only, no browser Origin). A demoted React debug page remains at `/` for diagnostics and optional WebSocket ownership. `packages/protocol` validates messages with Zod. The UI sends narrow events, not snapshots. A final phrase or typed message gets a client ID for deduplication and an independent server ID for delivery. One paired host gets the oldest unanswered turn until it acknowledges it with a reply or failure. Hangup clears the call; releasing the panel or WebSocket revokes the UI and host.

The app binds IPv4 loopback, checks Host, validates WebSocket Origin for the debug page, rejects browser-origin `/host` and `/ui` calls, disables framing and exposes no cross-origin permissions. Trusted localhost hosts may **`attach`** without a pairing code when a UI is open; legacy one-time codes still work. Subsequent host requests need the in-memory bearer. This assumes a trusted local machine; it is not multi-user isolation. On shared machines `YOO_REQUIRE_TOKEN=1` adds a per-install token file (`~/.yoo/runtime.token`, mode `0600`) that every `/host`, `/ui` and `/transcripts` call must repeat; the MCP server and extension read it automatically.

Calls are also transcribed locally: each caption appends to `~/.yoo/transcripts/<callId>.jsonl` (best effort — a full disk never drops a turn), readable only by the paired bearer via `POST /transcripts`. `YOO_TRANSCRIPTS=0` disables recording.

## Face and voice

`apps/ui` owns `SpeechRecognition`, the voice worker, [playback](voice.md), and the original layered SVG companions. The IDE panel ports that same desk rig (Pip, Nori, Mochi, Dot) in `apps/vscode/buddy.js`. Gaze and posture use host state. Streaming text or an approved editor operation engages the keyboard; tool selection/review engages the mouse. These are representations of reported activity, not monitoring or controlling physical input. Speech gestures start with mouth activity. Mouth openings follow the audio envelope, not exact vowel or consonant identification. Device speech uses timing and word boundaries. CSS honors reduced motion; still uploads get no facial animation.

The local asset server only serves the built entrypoint and its assets. No remote avatar links, prompts, recordings or uploaded images go to the runtime. The optional model download is a browser request for static files, not speech sent to a TTS service.
