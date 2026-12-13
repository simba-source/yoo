# Agent install playbook for Yoo

When a user pastes `https://github.com/simba-source/yoo` (or a clone path) and says **add this Yoo companion to my IDE** — or asks you to **add / install / set up Yoo**, or says **make it happen** — **you execute the setup yourself**. Do not deliver a runbook. Do not tell the user to run `pnpm`, `host`, or install commands. Run them in the agent shell.

Only stop for steps that truly need a human: microphone permission, IDE chat sign-in, or a single IDE reload if the CLI cannot reload the window.

**Product face:** the **Yoo Call** column beside the agent chat — command **Yoo: Call to Agent** (`yoo.openBesideAgents`), the status-bar button, or the editor-title Call button. Cursor rejects extension view containers on the secondary sidebar, so Call is an editor column on the right of the file, next to Agents. Not the left activity bar, not the Explorer footer, and not the browser page on `:7420`.

## One command (preferred)

From the repo root, run:

```sh
pnpm yoo:install
```

(`node scripts/make-it-happen.mjs` is the same entrypoint.)

That script **builds if needed**, merges Cursor MCP + call rule, **links the extension** into `~/.cursor/extensions`, **starts the runtime** on `127.0.0.1:7420` if it is down, and **launches an Extension Development Host** with the Call panel auto-focused (prefer beside Agents) when the Cursor/VS Code CLI is on PATH. The extension also auto-starts the runtime when the panel opens.

Flags agents may use:

- `--dry-run` — print actions only
- `--no-host` — skip IDE launch (config + runtime only)
- `--no-runtime` — skip starting the runtime
- `--project .` — also write project-local `.cursor/mcp.json` + rule

## Cursor path (if you must step through)

1. **Locate or clone** the repo (prefer an existing clone).
2. **Execute** `pnpm yoo:install` (or the equivalent steps below yourself).
3. **Verify** `http://127.0.0.1:7420/health` returns protocol `2`.
4. **Verify** MCP: `yoo_ensure_ui` / `yoo_call_status`. If tools are missing/errored, **do not ask the user to click Reload** — bump `mcpServers.yoo.env.YOO_MCP_REV` in `%USERPROFILE%\.cursor\mcp.json` (or re-run `pnpm yoo:install-cursor`, which writes a fresh rev). Cursor treats that as a new server config and respawns tools. `cursor --add-mcp` is broken on Windows (`cursor.cmd` strips JSON quotes); skip it there.
5. **Attach** with `yoo_connect` **without** a pairing code once the Yoo Call panel owns the UI. Legacy codes still work if supplied.
6. **Call** — ask the user to press **Call to Agent** (status bar, editor title, or the command). Then loop `yoo_listen` → `yoo_set_state` as needed → `yoo_speak` / `yoo_ask`. Follow `.cursor/rules/yoo-call.mdc`.

Hard truth: MCP tools are agent-invoked. You talk back while this agent turn is active and you keep calling the tools. The Call panel’s **Call** button asks the Cursor agent chat to `yoo_connect` with an empty code. A language-model host is optional and is not the Cursor path.

## VS Code

Same: run `pnpm yoo:install`. **Yoo: Call to Agent** opens the call column in the Extension Development Host (auto-open is attempted). **Call** attaches without a pairing code when that panel is open.

## What you must not do

- Do **not** reply with “run these commands” as the deliverable.
- Do **not** send the user to the browser marketing/debug page as the main UX.
- Do **not** invent progress — check `/health`, MCP tools, and the sidebar.

## Safety

- Never expose the runtime beyond `127.0.0.1`.
- Never commit secrets, tokens, or pairing codes.
- `pnpm yoo:install-cursor` / make-it-happen MCP merge must not wipe other MCP servers.
- Do not `npm publish` or force-push.
