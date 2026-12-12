# Agent install playbook for Yoo

When a user pastes `https://github.com/simba-source/yoo` (or a clone path) and asks you to **add / install / set up Yoo** in their IDE, do the whole setup yourself. Do not stop at instructions unless a step truly needs the human (microphone permission, Copilot sign-in, or Cursor MCP reload).

## Cursor (stdio MCP) — autonomous path

1. **Clone or locate the repo.** Prefer an existing clone. Otherwise:
   ```sh
   git clone https://github.com/simba-source/yoo.git
   cd yoo
   ```
2. **Install and build** (Node 22+, pnpm 9.15.9):
   ```sh
   pnpm install --frozen-lockfile
   pnpm build
   ```
3. **Register MCP + call rule** (safe merge; backs up first):
   ```sh
   pnpm yoo:install-cursor
   ```
   For a project-local config instead of the user global:
   ```sh
   pnpm yoo:install-cursor --project .
   ```
4. **Start the runtime** if port 7420 is free:
   ```sh
   pnpm start
   ```
   Open `http://127.0.0.1:7420` (or tell the user to). Keep that process running.
5. **Reload MCP** if the `yoo_*` tools are not yet visible in this session (Cursor Settings → MCP, or restart the agent). Then verify with `yoo_ensure_ui` / `yoo_call_status`.
6. **Pair.** In the Call UI choose **MCP · manual** → **Get pairing code**. Call `yoo_connect` with that 16-hex code. Or open a WebSocket to `ws://127.0.0.1:7420/ws` (Origin `http://127.0.0.1:7420`), send `{"op":"pair","kind":"mcp"}`, read `session.pairing.code`, then `yoo_connect`.
7. **Call.** Ask the user to start the call in Yoo (or click Start). Loop `yoo_listen` → `yoo_set_state` as needed → `yoo_speak` / `yoo_ask`. Follow `.cursor/rules/yoo-call.mdc`.

Hard truth: MCP tools are agent-invoked. You talk back while this agent turn is active and you keep calling the tools. For a fuller hands-free loop, use the VS Code adapter (`pnpm host` + **Yoo: Connect**).

## VS Code / Copilot — autonomous path

1. Same clone / `pnpm install` / `pnpm build` / `pnpm start`.
2. Launch the Extension Development Host: `pnpm host`.
3. Tell the user to run **Yoo: Connect** in that window, paste the pairing code from the UI (**VS Code · automatic**), and start the call. You cannot complete Copilot consent or Command Palette steps without them.

## Safety

- Never expose the runtime beyond `127.0.0.1`.
- Never commit secrets, tokens, or pairing codes.
- `pnpm yoo:install-cursor` merges; it must not wipe other MCP servers.
- Do not `npm publish` or force-push.
