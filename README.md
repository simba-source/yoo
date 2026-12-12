# Yoo

Talk to your coding agent **inside the IDE**. Yoo is the Call panel on the **right**, beside Agents, with a desk avatar (Pip, Nori, Mochi, or Dot), captions, and mute — driven by your existing agent (Copilot adapter or MCP). **No separate API key.**

## Add this companion

Paste this into your coding agent:

`https://github.com/simba-source/yoo`

Say: **add this Yoo companion to my IDE.**

The agent installs it and opens **Yoo: Open Beside Agents**. The extension starts the local runtime. You pick an avatar, press **Call**, and talk.

### In the Call panel

1. The panel sits in the auxiliary bar beside Agents. The activity-bar **Yoo** icon opens the same Call view.
2. Choose **Pip**, **Nori**, **Mochi**, or **Dot**. **Upload** a PNG, JPEG, or WebP if you want a still. **Generate** keeps a prompt on this machine — this install has no image model, and a prompt that names one buddy selects that existing character.
3. Open a **trusted** local folder. **Connect agent** (Copilot in VS Code), **or** in Cursor ask the agent to call `yoo_connect` (no pairing code while the panel is open).
4. Press **Call**. Use mute, interrupt, hang up, and the caption log.

Commands: **Yoo: Open Panel**, **Yoo: Start Call**, **Yoo: Hang Up**, **Yoo: Connect**, **Yoo: Disconnect**.

[Detailed VS Code / Copilot notes](docs/vscode.md) · [Demo](docs/demo-script.md)

**Chat** sends text to a selected Copilot model via `vscode.lm`. It does not control an existing Copilot Chat thread. **Coding** adds tools for sharing the active file and applying a small, exact replacement. You review each action in VS Code. Auto Save must be off for edits.

## Cursor + MCP

Yoo’s MCP server lets the coding agent drive presence (`yoo_listen`, `yoo_speak`, `yoo_set_state`, …) while the **sidebar** is the call surface.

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

1. Open **Yoo: Open Beside Agents** and pick a desk buddy.
2. Ask the agent to call `yoo_connect` (no code; panel must be open). Legacy pairing codes still work if you pass one.
3. Press **Call**, then ask the agent to loop `yoo_listen` → `yoo_speak` / `yoo_ask`, with `yoo_set_state` as needed.

**Honest limit:** MCP tools are agent-invoked. The agent replies while you are in an agent turn. For a fuller hands-free Copilot loop, use **Yoo: Connect** in VS Code. See [protocol](docs/protocol.md) and [roadmap](docs/ROADMAP.md).

## What is not the product face

`http://127.0.0.1:7420` remains a **debug / fallback** page (manual pairing, voice preview, the same desk buddies). It is not the primary UX. “Get pairing code” stays behind **Advanced** on that page only.

## Privacy

- One local user; runtime binds `127.0.0.1` only. Do not tunnel or forward the port.
- English Web Speech may send mic audio to the browser/webview vendor. Typed input avoids that.
- Neural voices in the debug UI download ~94 MB once; the sidebar uses device speech synthesis for answers by default.

## Troubleshooting

- **Sidebar can’t connect:** run **Yoo: Open Beside Agents** again. The panel starts the runtime. `/health` should report protocol `2`.
- **UI busy:** close the other Yoo sidebar or debug browser tab that owns the call UI.
- **No agent:** **Yoo: Connect** (Copilot) or `yoo_connect` from the Cursor agent with the panel open.
- **No answer:** check IDE approvals, Copilot sign-in, or that the MCP agent is still looping listen/speak.

## Develop

See [architecture](docs/architecture.md) and [contributing](CONTRIBUTING.md). License: [Apache-2.0](LICENSE). [NOTICE](NOTICE).
