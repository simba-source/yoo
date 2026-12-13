# Local call protocol v2

See [schemas](../packages/protocol/src/index.ts) and [state machine](../apps/runtime/src/conversation.ts). No compatibility with the prototype's `/session`, free-form patches, endpoint file or avatar tools. Only the UI can start a call.

## Browser

`GET /health` reports the service and protocol version. A single same-origin WebSocket at `/ws` receives `{session}` and sends `op` events:

- `pair` with `kind: "vscode" | "mcp"` creates a single-use code for two minutes. `disconnect` invalidates it and ends any connection.
- `start` requires a paired host. `final` requires the active `callId`, a fresh UUID `id`, and nonempty `text` (up to 4,000 characters). Interims never leave the UI for the runtime.
- `cancel` and `hangup` require `callId`. Cancel clears pending turns. Hangup also forgets the in-memory call and captions (locally saved transcripts persist — see below). Neither can undo completed edits or retract provider requests.

The transcript retains the last 60 lines in memory. Up to 12 unanswered turns queue per call, with 4,096 distinct submissions per call. Each head expires after two minutes. Repeating a browser ID is harmless; repeating words intentionally with a new ID is a new turn.

## Native host

`POST /host` with JSON, no browser Origin or redirects. Prefer `{op:"attach", workspace, mode}` when a Call UI is already open (sidebar `/ui` or debug WebSocket). A new attach replaces the previous host token. Legacy `{op:"pair", code, workspace, mode}` still works with a UI-generated code. `workspace` is the selected folder name; `mode` is `chat`, `code` or `mcp`. Keep the returned token in memory only, and authenticate subsequent requests with `Authorization: Bearer …`.

The IDE sidebar claims the Call UI with `POST /ui` (`open` / `poll` / `close` plus the same narrow UI events as the WebSocket). Only one UI owner at a time.

- `poll` returns `{callId, turn}`. A null call means idle. A null turn means no work; otherwise `turn` has `{id,text}`. Poll even while working. Abort if the ID changes. Reset history on a new call.
- `state` takes the head `id` and `state` (`thinking`, `typing`, `mousing`). `reply` takes `id` and `text` (up to 16,000 characters); `fail` takes `id` and a brief, safe `message`. Completions atomically advance the queue. A stale write returns 409. Never automatically replay a side effect.
- `status` returns `callId`, `state`, `pending`. `hangup` requires the current `callId`. `disconnect` revokes access. Expiry or missing credentials return 401. The automatic host lease lasts 15 seconds; MCP expires after five minutes of inactivity. For tests or MCP-only use `YOO_RUNTIME_PORT` can set a matching port on the runtime and MCP process. The VS Code extension uses 7420 only.

## Stdio MCP

`yoo_connect({code})` pairs the process in manual mode. `yoo_listen({timeoutMs?})` returns `{turnId,text,timedOut:false}` for the oldest unanswered turn, even one queued before listening. Default wait 20 seconds; range 250–45,000 ms. listen also waits for the user to press **Call** — with no call up it returns `{timedOut:true,noCall:true}` instead of failing, so the agent can start its loop first. A timeout, client cancellation or repeated listen never acknowledges a turn. One outstanding listen per process. The server ships `instructions` describing the connect → listen → speak loop so MCP clients keep the call going without a bespoke rule file.

`yoo_set_state({turnId,state})` reports activity. `yoo_speak({turnId,text})` queues an answer; its acknowledgement is **not** proof that the user heard it. `yoo_ask({turnId,prompt,timeoutMs?})` replies and listens again. `yoo_hangup()` ends the call. `yoo_call_status()`, `yoo_ensure_ui()` and `yo://session` are limited to connectivity, counts, state or instructions. They return no tokens, pairing codes, workspace paths, avatar data or captions.

`yoo_transcripts({callId?})` lists locally saved calls or returns one call's lines. Reads are bearer-gated like replies.

## Local transcripts

Each call is appended as JSONL under `~/.yoo/transcripts/<callId>.jsonl` (override the root with `YOO_DATA_DIR`): start and end markers plus every caption with an ISO timestamp. Files are mode `0600`; nothing leaves the machine. `YOO_TRANSCRIPTS=0` disables recording — `POST /transcripts` (`list` / `get`, host-only, bearer required) still reads what exists. Hangup clears the in-memory call but keeps the saved transcript.

## Optional loopback token

The default posture assumes a trusted single-user machine. `YOO_REQUIRE_TOKEN=1` hardens multi-user boxes: the runtime generates a token, writes it to `~/.yoo/runtime.token` (mode `0600`), and every `/host`, `/ui` and `/transcripts` call must repeat it as `X-Yoo-Token`. The MCP server and the VS Code extension read the file (or `YOO_RUNTIME_TOKEN`) automatically; other local users cannot. `/health` stays open and the debug WebSocket keeps its same-origin check.
