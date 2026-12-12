# Yoo

Talk to your coding agent while you work. Yoo turns a final microphone transcript or typed message into a turn, reads the answer aloud, and gives your agent an animated desk companion. **No separate API key.** You still need access to your chosen IDE model.

![Yoo setup with Pip at the keyboard, four original companions, a voice preview and connection instructions](docs/yoo.png)

## Make a two-way call

Use Node.js 22+, [pnpm 9.15.9](https://pnpm.io/installation), Chrome or Edge, and desktop VS Code with the `code` command on PATH and Copilot enabled. Windows PowerShell, macOS and Linux use the same commands.

```sh
git clone https://github.com/simba-source/yoo.git
cd yoo
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

1. Open **http://127.0.0.1:7420** in one browser tab. Try **Preview** to load the voice first. Keep the terminal running.
2. In a second terminal in `yoo`, run `pnpm host`. In the **Extension Development Host** window open a trusted local project. This loads the extension for that window without installing it globally.
3. Run **Yoo: Connect** from the VS Code Command Palette. Select the workspace, **Chat** or **Coding**, and an available Copilot model. Review the consent prompt. In the browser click **Get pairing code**, then paste it in the VS Code prompt.
4. Verify the folder and mode, then **Start voice call** or **Start without mic**. Try “Remember the project name Orchid” and “What was the name?” The paired extension handles subsequent turns automatically. Use **Interrupt** to stop speech and clear pending work, **Hang up** to end the call, and **Disconnect agent** to revoke pairing.

For later runs use `pnpm start` and `pnpm host`. Rebuild after source changes. [Detailed VS Code setup and limitations](docs/vscode.md) · [Demo and verification](docs/demo-script.md)

**Chat** sends text to a selected Copilot model via `vscode.lm`. It does not control an existing Copilot Chat thread. **Coding** adds tools for sharing the active file and applying a small, exact replacement. You review each action separately in VS Code. Auto Save must be off for edits. Yoo never saves, runs a shell for the model, or grants tool permissions.

## Add to Cursor in about a minute

**Fastest:** paste `https://github.com/simba-source/yoo` into Cursor or Copilot and ask it to *install / add Yoo to my IDE*. Follow [AGENTS.md](AGENTS.md) — the agent should clone, build, run `pnpm yoo:bootstrap-cursor`, start the runtime, pair, and drive the call tools itself.

Yoo runs in Cursor as a **stdio MCP** server. First build Yoo once (`pnpm install --frozen-lockfile && pnpm build`), then pick one:

**Option A — one command (merges safely, backs up first):**

```sh
pnpm yoo:install-cursor            # adds Yoo to %USERPROFILE%\.cursor\mcp.json (global)
pnpm yoo:install-cursor --dry-run  # preview the change, write nothing
pnpm yoo:install-cursor --project .  # instead drop .cursor/mcp.json + rule into a repo
```

It never clobbers your other MCP servers and copies the call [rule](.cursor/rules/yoo-call.mdc) for project installs.

**Option B — copy-paste.** Add this to `%USERPROFILE%\.cursor\mcp.json` (merge into any existing `mcpServers`), replacing the path with the absolute path to your built `apps/mcp/dist/index.js` (forward slashes work on Windows):

```json
{
  "mcpServers": {
    "yoo": { "command": "node", "args": ["C:/path/to/yoo/apps/mcp/dist/index.js"] }
  }
}
```

Reload Cursor and confirm `yoo_call_status` is listed. Opening **this repo** in Cursor already picks up the bundled [`.cursor/mcp.json`](.cursor/mcp.json) and rule after a build.

### Start a two-way call in Cursor

1. Run `pnpm start` and open **http://127.0.0.1:7420**. Choose **MCP · manual** and **Get pairing code**.
2. In a Cursor agent turn, ask it to call `yoo_connect` with that one-time code. The code can be visible to the model and chat history, so only pair a trusted client.
3. Start the call in Yoo, then ask the agent to loop `yoo_listen` → `yoo_speak` (with the returned `turnId`), using `yoo_set_state` and `yoo_ask` as needed. The bundled rule nudges the agent to do this and keep normal edit tools.

**Honest limit:** MCP tools are *agent-invoked*. An MCP server cannot wake an idle agent, so in Cursor today Yoo talks back **while you are in an agent turn** and the agent keeps calling the tools; a client may also cap the loop or end a tool call early. For a fuller hands-free loop, use the automatic [VS Code/Copilot adapter](docs/vscode.md). See the [protocol](docs/protocol.md) and [roadmap](docs/ROADMAP.md).

## Looks like your editor

Yoo matches your editor instead of looking like a separate app. The Call UI follows your OS light/dark setting with a manual **Theme** toggle, and the avatar card uses an accent-driven ambient glow (not hardcoded), honoring reduced motion. When paired through the **VS Code adapter**, Yoo reads the editor's theme kind (light / dark / high-contrast) and an accent (if you set one in `workbench.colorCustomizations`) and pushes it so the UI restyles to match — the header then shows **Matches editor**. In the standalone browser (the Cursor path today) there is no editor channel, so Yoo approximates with the OS theme and toggle. See [the roadmap](docs/ROADMAP.md#theme-sync-honest-boundaries) for the webview panel that would inherit the theme exactly.

## Privacy and organization use

- One local user and one browser at a time. Don't expose the runtime through a tunnel or forwarded port. Calls and pairing credentials stay in memory in Yoo. The browser keeps avatar choices, uploads and cached model files in site data. Clear site data to remove them.
- English Web Speech recognition may send audio to the browser vendor. Typed input with the mic off avoids that. Final text, model context and explicitly shared editor contents follow your IDE/provider's data policies, quotas and fees. Don't share secrets. Recognition can make mistakes.
- Three [neural voices](docs/voice.md) synthesize locally after a first download of about 94 MB from Hugging Face. Choose **Device** to skip it. A local English device voice or captions are the fallback. Uploaded images remain still. This release **does not contact Pollinations**; the prototype's remote image generator was removed.
- For teams, review the source and network destinations, get policy approval and let each developer opt in locally. No shared service, automatic workspace trust, global configuration changes or organization-wide installation.

## Troubleshooting

- **Runtime online, no agent paired:** start `pnpm host` and connect, or use the manual MCP instructions. A displayed transcript alone is not an agent response.
- **Old UI or occupied port:** finish any call, stop the old Yoo processes in their terminals, then rebuild and start this version. Use the exact URL above, not the old Vite port. `/health` should show protocol `2`. Refreshing the page revokes pairing.
- **No microphone:** embedded previews often deny access. Open the URL directly in Chrome or Edge, check the site's microphone permission, or type. Speech recognition pauses while Yoo prepares and plays audio to prevent feedback; press **Interrupt** before speaking again.
- **No answer:** check the IDE for approval prompts, Copilot sign-in, model tool support, quota and organizational policy. Retry with Chat or a new pairing code. In MCP mode resume the listening loop.
- **No sound:** check speaker state, try Preview, allow time for the download or choose Device. Without a local English voice and a working neural model, answers remain visible as captions.

## Develop

See [architecture and sources](docs/architecture.md) and [contributing](CONTRIBUTING.md). Fork, push a branch to your fork and open a pull request. Code and original artwork: [Apache-2.0](LICENSE). [Third-party notices](NOTICE).
