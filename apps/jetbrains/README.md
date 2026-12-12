# JetBrains (stub)

Yoo’s shipping surface today is the **VS Code / Cursor** extension (`apps/vscode`) — same VSIX works in both.

A native IntelliJ / JetBrains plugin is **not** implemented yet. When it is, expect:

- A tool-window Call panel (presence + captions + mute) talking to the same local runtime on `127.0.0.1:7420`
- An agent bridge via MCP (and later a thin IDE host), not a separate Yoo cloud API
- No injection into JetBrains AI chat transcripts — adjacency via a docked tool window, same honesty constraint as Cursor’s Agents Window

Until then, use VS Code or Cursor with `pnpm yoo:install`.
