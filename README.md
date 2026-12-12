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

## Cursor, Copilot and other MCP clients

For a tool-driven call, use a client that supports **stdio MCP**. This is an alternative to the automatic extension. An MCP server cannot make an idle IDE agent start a turn.

1. Build and start Yoo as above. Merge the relevant entry from [Cursor](examples/cursor-mcp.json) or [VS Code](examples/vscode-mcp.json) into your client's approved configuration. Replace the placeholder with the absolute path to `apps/mcp/dist/index.js` (forward slashes also work on Windows). Reload the server and check that `yoo_call_status` appears.
2. In the UI choose **MCP · manual**, get a code and ask the active agent to call `yoo_connect` with it. This one-time code can be visible to the IDE model and chat history. Only pair a trusted client.
3. Start the call in Yoo. Ask the agent to call `yoo_listen`, answer with `yoo_speak` using the returned `turnId`, and repeat until timeout or hangup. Ordinary host approvals still apply. See the [optional Cursor rule](examples/yoo-call.mdc) and [protocol](docs/protocol.md).

The agent must keep invoking the tools. Clients may limit the loop or end a tool call early. Use the automatic VS Code path for hands-free replies.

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
