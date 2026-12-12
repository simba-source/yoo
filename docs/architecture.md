# Why Yoo needs an active host

The prototype appended a caption in React and synchronized whole snapshots. There was no consumer unless an agent explicitly invoked an MCP tool. Worse, listening took the current caption IDs as a baseline, ignoring speech that arrived just before the tool call. An old snapshot could overwrite a new answer.

The [MCP tool specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) describes model-controlled tools. Serving a tool is not a trigger for an idle model. Yoo supports two distinct consumers:

- **VS Code**: a user-invoked command selects Copilot via [the Language Model API](https://code.visualstudio.com/api/extension-guides/ai/language-model). The extension polls the local call, submits turns through `sendRequest`, processes streamed text and optionally handles reviewed editor tools. It cancels the model token when a turn goes away. See [the adapter design](vscode.md).
- **MCP**: a stdio server translates listen/reply tools into the same queue protocol. The IDE agent owns the loop and its own native tools. There is no always-on background inference in the MCP server.

## Boundaries

`apps/runtime` serves the compiled React application and owns call state. `packages/protocol` validates messages with Zod. The browser sends narrow events, not snapshots. A final phrase or typed message gets a browser ID for deduplication and an independent server ID for delivery. One paired host gets the oldest unanswered turn until it acknowledges it with a reply or failure. Only the browser renders captions or plays audio. Each answer has a unique caption ID, so repeated snapshots cannot retrigger speech. Hangup clears the call; losing the UI socket also revokes its host.

The app binds IPv4 loopback, checks Host, validates the exact WebSocket Origin, rejects browser-origin host API calls, disables framing and exposes no cross-origin permissions. These choices follow the [MCP transport security guidance](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), although the internal HTTP API is **not** an MCP transport. A one-time code authorizes the selected host kind; subsequent host requests need its in-memory bearer. Neither a token file nor a bearer in the browser is needed. This assumes a trusted local machine and browser; native processes can impersonate browser headers. It is not multi-user isolation.

## Face and voice

`apps/ui` owns `SpeechRecognition`, the voice worker, [playback](voice.md), and original layered SVG companions. Gaze and posture use host state. Streaming text or an approved editor operation engages the keyboard; tool selection/review engages the mouse. These are representations of reported activity, not monitoring or controlling physical input. Speech gestures start with mouth activity. Mouth openings follow the audio envelope, not exact vowel or consonant identification. Device speech uses timing and word boundaries. CSS honors reduced motion; still uploads get no facial animation.

The local asset server only serves the built entrypoint and its assets. No remote avatar links, prompts, recordings or uploaded images go to the runtime. The optional model download is a browser request for static files, not speech sent to a TTS service.
