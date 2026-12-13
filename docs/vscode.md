# Yoo sidebar in VS Code / Cursor

Yoo’s primary surface is a **Call webview** in the activity bar and the **auxiliary / secondary sidebar** (beside Agents in Cursor): still companions (Owl, Bear, Fox, Otter, Capy, Bot), Upload, Generate, state chip, captions, Call / Hang up / mute. The extension **auto-starts** the local runtime when the panel opens. In Cursor, **Call** asks the agent chat to `yoo_connect` with an empty code. A language-model picker is only used when the IDE exposes one. Generate stores a prompt locally; this repo has no image model.

## Run

Prefer one-shot bring-up from the repo root (agents should run this themselves):

```powershell
pnpm yoo:install
```

That builds if needed, links the extension, starts the runtime, and opens an Extension Development Host with the Call panel focused beside Agents when possible.

Manual pieces if you are debugging:

1. `pnpm build` then open the Yoo Call panel — the extension spawns the runtime if `/health` is down.
2. **Yoo: Open Beside Agents** (or **Yoo: Open Panel**) in a trusted local folder.
3. **Chat model path (when the IDE exposes one):** **Yoo: Connect** / **Connect agent**. Pick folder, Chat/Coding, and model. Auto-attach — no pairing code.
4. **Cursor / MCP path:** keep the panel open; agent calls `yoo_connect` with an empty code.
5. Press **Call**. **Yoo: Disconnect** stops a host session that the extension started.

Restricted Mode, virtual workspaces, and remote windows are not supported.

## What you approve (Coding mode)

Same as before: **Share Once** and **Apply Once** modals; Auto Save must be off; Yoo never saves or runs a shell for the model. See the prior review rules — one unique literal replacement, at most 300 characters per string.

## Data

- The sidebar talks to `http://127.0.0.1:7420/ui` and `/host` from the extension host (no browser Origin). Pairing codes are optional when the panel owns the UI (`attach`).
- Captions and presence live in the webview. Device speech synthesis may run in the panel. Unmute uses the webview’s SpeechRecognition when the IDE allows the microphone; otherwise Windows speech recognition in the extension host sends the transcript to the runtime for `yoo_listen`. The Mute / Unmute label matches whether capture is actually on.
- Chat-model path: final transcripts go to the selected model with the last 12 exchanges of context within a call.

## Offline verification

```powershell
node --test apps/vscode/test/adapter.test.cjs apps/vscode/test/host.test.cjs apps/vscode/test/bridge.test.cjs
```

## Debug browser page

`http://127.0.0.1:7420` is a demoted debug UI. Prefer the sidebar. Advanced manual pairing codes remain there for diagnostics only.
