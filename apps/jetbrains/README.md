# Yoo for JetBrains

A thin tool-window client for IntelliJ-based IDEs. It docks the **same local runtime**
(`http://127.0.0.1:7420`, loopback only) in a right-hand **Yoo Call** tool window via JCEF —
the JetBrains counterpart of the VS Code "Yoo: Call to Agent" column.

## Status

Source-complete, **not yet published or CI-built**. The plugin intentionally contains no
call logic of its own: presence, captions, and the turn protocol live in `apps/runtime`,
so this client stays a docked view plus a health check. Building requires the IntelliJ
Platform SDK (Gradle downloads it on first build).

## Build and run

```sh
cd apps/jetbrains
gradle wrapper          # once, if no wrapper jar is checked in
./gradlew buildPlugin   # produces build/distributions/yoo-jetbrains-0.0.1.zip
./gradlew runIde        # launches a sandboxed IDE with the plugin installed
```

Then start the runtime (`pnpm start` from the repo root) and open the **Yoo Call** tool
window on the right. If the runtime is down, the window says so instead of failing odd.

## Talking to an agent

JetBrains agent surfaces (Junie, AI Assistant MCP) can attach to the same stdio MCP
server the Cursor path uses:

```json
{
  "mcpServers": {
    "yoo": { "command": "node", "args": ["/absolute/path/to/yoo/apps/mcp/dist/index.js"] }
  }
}
```

With the tool window open, the agent attaches with `yoo_connect` and an empty code, then
loops `yoo_listen` → `yoo_speak` / `yoo_ask`, same as Cursor. See
[../../docs/protocol.md](../../docs/protocol.md).

## Honest limits (same as everywhere)

- MCP tools are agent-invoked: the agent answers while its turn is active.
- No injection into JetBrains AI chat transcripts — adjacency via the docked window.
- The embedded page is the runtime's local UI; Web Speech may send mic audio to the
  JCEF/Chromium vendor. Typed input avoids that.
