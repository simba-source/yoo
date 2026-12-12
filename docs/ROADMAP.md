# Yoo roadmap

Yoo is a call-presence layer on top of your existing IDE agent. It does not replace the coding
agent and needs no separate API key. This page tracks what ships today, the quick wins just
landed, and clearly-scoped next steps. It is intentionally honest about limits.

## Shipped today

- Local runtime (`127.0.0.1:7420`) with origin/host checks, one paired consumer, and an in-memory
  bearer. React Call UI with animated companions, captions and local neural/device voices.
- Two real two-way paths: a **VS Code/Copilot adapter** (`vscode.lm`, hands-free loop) and a
  **stdio MCP server** for Cursor and other MCP clients (agent-invoked loop).
- End-to-end automated coverage: runtime queue protocol, MCP stdio, the VS Code adapter, voice
  timing, and a headless browser suite that drives the production UI, WebSocket, HTTP and polling
  adapter with doubles for mic/model/playback.

## Just landed (quick, safe wins)

- **Theme sync.** The Call UI tracks light/dark from the OS (`prefers-color-scheme`) with a manual
  toggle, and matches a paired VS Code editor's theme kind and accent when the adapter pushes them.
- **Accent-driven ambient lighting.** The avatar card and console glow uses the live accent color
  (no hardcoded teal) and respects `prefers-reduced-motion`.
- **Quiet presence.** Calmer idle/listening states, smooth transitions, no new popups.
- **One-command Cursor install.** `pnpm yoo:install-cursor` merges Yoo's MCP entry into
  `~/.cursor/mcp.json` (or a project's `.cursor/mcp.json`) without clobbering other servers, backs
  up first, and supports `--dry-run`. A bundled `.cursor/rules/yoo-call.mdc` makes it feel native.

## Theme sync: honest boundaries

- **Inside VS Code (adapter path):** the extension reads `ColorThemeKind` (light / dark /
  high-contrast) and, when the user set one, an accent from `workbench.colorCustomizations`, then
  pushes it to the runtime so the browser Call UI restyles to match. This is a real sync of the
  *kind*; the extension host API does not expose a theme's full token palette.
- **If Yoo ever becomes a VS Code webview view** (see below), it could use `var(--vscode-*)` CSS
  variables directly and inherit the theme exactly. That panel does not exist yet.
- **Standalone browser (Cursor today):** there is no editor channel, so the UI *approximates* by
  following the OS color scheme plus the manual accent/theme toggle. It blends in but cannot read
  Cursor's exact theme colors.

## Prioritized next steps

### High value
1. **VS Code webview side panel.** Host the Call UI as a `WebviewView` so it lives in the IDE
   chrome and inherits the theme exactly via `var(--vscode-*)`. Largest "feels inbuilt" win.
2. **Packaging / one-click launcher.** Prebuilt desktop launcher (the `src-tauri` scaffold is a
   start) or a `.vsix` for the adapter so newcomers skip the two-terminal dance.
3. **Security hardening.** Optional per-session token file for stricter local isolation, tighter
   CSP review, and a documented threat model for multi-user machines (today assumes a trusted box).

### Medium value
4. **Better neural voices.** More voices/languages, faster cold start, smaller first download than
   the current ~94 MB.
5. **Optional lip-sync worker (MuseTalk-style).** An opt-in local worker for stronger mouth sync on
   raster avatars; keep the SVG rig as the zero-dependency default.
6. **Cross-platform polish.** Verify audio/mic and launcher paths on macOS and Linux beyond CI.
7. **Marketplace / registry listing.** A path to an MCP registry entry and/or VS Code Marketplace
   once packaging lands (no publish is done here).

### Lower value / later
8. **Telemetry-off privacy posture (explicit).** Yoo already sends nothing to analytics; document
   and add a visible "no telemetry" statement and a self-audit checklist.
9. **Multiple avatars / richer scenes** and per-project presence presets.
10. **Configurable accent even without an editor** (color picker in the UI) for the browser path.

## Non-goals

- Replacing or driving the IDE's coding agent, or requiring a user API key.
- Claiming Cursor can run a fully hands-free voice loop from an idle agent — MCP tools are
  agent-invoked, so Cursor replies while you are in an agent turn. The VS Code adapter is the
  fuller hands-free path.
