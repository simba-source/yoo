# Yoo

Talk to your coding agent **inside the IDE**. Yoo is the Call panel on the **right**, beside Agents, with a still companion (Owl, Bear, Fox, Otter, Capy, or Bot), captions, and mute — driven by the Cursor agent chat or an IDE chat model. **No separate API key.**

## Add this companion

**Easiest (VS Code or Cursor, no build tools needed):**

1. Download **yoo-vscode.vsix** from the [latest release](https://github.com/simba-source/yoo/releases/latest).
2. In VS Code: Extensions view (`Ctrl+Shift+X`) → **⋯** menu → **Install from VSIX…** → pick the file → reload.
3. Click **Call to Agent** in the status bar. Done.

The VSIX is self-contained: the extension starts the bundled runtime through the editor itself (no Node.js install) and registers the Yoo MCP tools with your agent chat automatically on activation. **First run absorbs into your IDE:** Yoo detects the IDE flavor, warms the runtime, opens the Call panel, and asks the IDE's own agent chat to connect itself (`yoo_ensure_ui` → `yoo_connect`) — one reload finishes the handshake. Works the same in VS Code, VS Code Insiders, and Cursor.

**Windows, one line from source (PowerShell):**

```powershell
iwr -UseBasicParsing https://raw.githubusercontent.com/simba-source/yoo/main/install.ps1 | iex
```

It installs git/Node/pnpm if missing, clones to `%USERPROFILE%\yoo`, builds, installs the extension into VS Code (or Cursor), starts the runtime, and opens the folder. Reload the window, then click **Call to Agent** in the status bar.

**Or paste this into your coding agent:**

`https://github.com/simba-source/yoo`

Say: **add this Yoo companion to my IDE.**

The agent installs it and opens **Yoo: Call to Agent**. The extension starts the local runtime. You pick an avatar and a voice, press **Call to Agent**, and talk.

### In the Call panel

1. The panel sits in the auxiliary bar beside Agents. The activity-bar **Yoo** icon opens the same Call view.
2. Choose **Pip**, **Nori**, **Mochi**, or **Dot**. **Upload** a PNG, JPEG, or WebP if you want a still. **Generate** keeps a prompt on this machine — this install has no image model, and a prompt that names one buddy selects that existing character.
3. Open a **trusted** local folder. Press **Call** in the panel. In Cursor that asks the agent chat to `yoo_connect` with an empty code. No pairing code while the panel is open.
4. Press **Call**. Use mute, interrupt, hang up, and the caption log.

Commands: **Yoo: Open Panel**, **Yoo: Start Call**, **Yoo: Hang Up**, **Yoo: Connect**, **Yoo: Disconnect**.

**Hands-free:** toggle **Hands-free** in the panel and say “Hey Yoo …” while the panel is open. The wake phrase starts the call (and sends the rest of your sentence) without touching the mouse. English Web Speech only.

**Coding** also offers the model two focused, consent-inherited tools after you approve a file share: **share_selection** (the lines you selected) and **share_diagnostics** (the file’s errors/warnings). Every replacement previews in the IDE diff viewer before the Apply modal.

**Transcripts:** every call is saved locally as JSONL in `~/.yoo/transcripts/` (mode `0600`; nothing leaves the machine). The agent can list or read them with `yoo_transcripts`. Set `YOO_TRANSCRIPTS=0` to disable recording; set `YOO_DATA_DIR` to move the folder.

[Detailed IDE notes](docs/vscode.md) · [Demo](docs/demo-script.md)

**Chat** sends text to a selected IDE chat model via `vscode.lm` when the editor exposes one. It does not control an existing Cursor agent thread. **Coding** adds tools for sharing the active file and applying a small, exact replacement. You review each action in the IDE. Auto Save must be off for edits.

## Cursor + MCP

Yoo’s MCP server lets the coding agent drive presence (`yoo_listen`, `yoo_speak`, `yoo_set_state`, …) while the **sidebar** is the call surface. The server ships loop **instructions** so the agent keeps the call alive unprompted, and `yoo_listen` waits for you to press **Call** instead of failing when idle.

**VS Code Copilot chat:** this repo ships [`.vscode/mcp.json`](.vscode/mcp.json) — open the cloned folder in VS Code and Copilot chat discovers the Yoo server itself (after `pnpm yoo:install` builds it). Approve the trust prompt once.

**Fastest:** paste `https://github.com/simba-source/yoo` and say **add this Yoo companion to my IDE.** Agents must run setup themselves — see [AGENTS.md](AGENTS.md).

```sh
pnpm yoo:install                   # one-shot: build, MCP, extension link, runtime, IDE host
pnpm yoo:install-cursor            # MCP merge only → %USERPROFILE%\.cursor\mcp.json
pnpm yoo:install-cursor --project .  # project-local .cursor/mcp.json + rule
```

Or merge manually (forward slashes work on Windows):

```json
{
  "mcpServers": {
    "yoo": { "command": "node", "args": ["C:/path/to/yoo/apps/mcp/dist/index.js"] }
  }
}
```

### Two-way call in Cursor

1. Open **Yoo: Call to Agent** (status bar, editor title, or command palette) and pick a companion (Owl, Bear, Fox, Otter, Capy, or Bot) and a voice.
2. Press **Call**. The panel asks the agent chat to `yoo_connect` with an empty code. Legacy pairing codes still work if you pass one.
3. The agent loops `yoo_listen` → `yoo_speak` / `yoo_ask`, with `yoo_set_state` as needed.

**Honest limit:** MCP tools are agent-invoked. The agent replies while you are in an agent turn. See [protocol](docs/protocol.md) and [roadmap](docs/ROADMAP.md).

## What is not the product face

`http://127.0.0.1:7420` remains a **debug / fallback** page (manual pairing, voice preview, the same desk buddies). It is not the primary UX. “Get pairing code” stays behind **Advanced** on that page only.

## Privacy

- One local user; runtime binds `127.0.0.1` only. Do not tunnel or forward the port.
- On shared machines, start the runtime with `YOO_REQUIRE_TOKEN=1`: local APIs then need a per-install token file (`~/.yoo/runtime.token`, mode `0600`) that the MCP server and extension read automatically. See [protocol](docs/protocol.md).
- English Web Speech may send mic audio to the browser/webview vendor. Typed input avoids that.
- Neural voices in the debug UI download ~94 MB once; the sidebar uses device speech synthesis for answers by default.

## JetBrains

A thin JCEF tool-window client for IntelliJ IDEs lives in [apps/jetbrains](apps/jetbrains) (source-complete; build with Gradle). It docks the same local runtime and pairs with Junie/AI Assistant over the same MCP server.

## Troubleshooting

- **Call can’t connect:** run **Yoo: Call to Agent** again. The panel starts the runtime. `/health` should report protocol `2`.
- **UI busy:** close the other Yoo sidebar or debug browser tab that owns the call UI.
- **No agent:** press **Call** or **Connect agent** in the panel so this chat runs `yoo_connect` with an empty code.
- **No answer:** check IDE approvals, or that the agent is still looping listen/speak.

## Develop

See [architecture](docs/architecture.md) and [contributing](CONTRIBUTING.md). License: [Apache-2.0](LICENSE). [NOTICE](NOTICE).
