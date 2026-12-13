# Yoo roadmap

Yoo is a call-presence layer on top of your existing IDE agent. It does not replace the coding
agent and needs no separate API key. This page tracks what ships today, the quick wins just
landed, and clearly-scoped next steps. It is intentionally honest about limits.

## Shipped today

- **IDE sidebar Call panel** (VS Code/Cursor webview): activity bar, Call / Hang up / mute, state
  chip, captions, avatar presence. Auto-attach to the local runtime (no pairing-code marketing).
- Local runtime (`127.0.0.1:7420`) with `/ui` panel channel, origin/host checks, one paired
  consumer, and an in-memory bearer. Browser page demoted to debug/fallback.
- Two real two-way paths: a **VS Code/Copilot adapter** (`vscode.lm`, hands-free loop) and a
  **stdio MCP server** for Cursor and other MCP clients (agent-invoked loop).
- Automated coverage: runtime turn protocol, MCP stdio, VS Code adapter/bridge, voice timing,
  and a headless browser suite against the debug UI.

## Just landed (quick, safe wins)

- **Sidebar-first pivot.** Primary UX is the in-IDE panel; marketing/pairing landing demoted.
- **Localhost attach.** Hosts can attach without a pairing code when the Call UI is open.
- **One-command Cursor install.** `pnpm yoo:install` (make-it-happen) builds, links the extension, writes MCP, starts runtime, and opens the IDE host. `pnpm yoo:install-cursor` remains the MCP-only merge.
- **Theme inheritance in the sidebar** via `var(--vscode-*)`.
- **Local call transcripts.** JSONL per call under `~/.yoo/transcripts` (mode `0600`), readable by the paired host over `POST /transcripts` and the `yoo_transcripts` MCP tool. `YOO_TRANSCRIPTS=0` opts out.
- **Loopback token hardening.** `YOO_REQUIRE_TOKEN=1` requires a per-install token file for every local API — the security-hardening item below, minus the formal threat-model doc.
- **Hands-free wake phrase.** Optional “Hey Yoo” listening in the Call panel starts the call and forwards the rest of the sentence.
- **Richer coding tools.** After the reviewed file share: selection and diagnostics sharing, and a diff preview before the Apply modal.
- **Self-driving MCP loop.** The server ships `instructions`, and `yoo_listen` waits for the user to press Call instead of erroring.
- **JetBrains client (source).** A JCEF tool-window plugin in `apps/jetbrains` docks the same runtime; Junie/AI Assistant attach over the same MCP server.
- **Self-absorbing install.** On first activation Yoo detects the IDE flavor (VS Code / Insiders / Cursor), merges its MCP server into that IDE's user config, warms the bundled runtime, opens the Call panel, and hands the IDE's own agent chat a connect prompt — the host agent finishes setup itself.

## Theme sync: honest boundaries

- **Sidebar webview:** inherits the editor theme through VS Code CSS variables.
- **Debug browser page:** demoted; not the product face.

## Prioritized next steps

### High value
1. **MuseTalk / prompt-to-image.** The sidebar already uses the animated SVG desk companions.
   Still open: an opt-in MuseTalk mouth worker, and a real local image model behind Generate.
2. ~~Packaging / one-click launcher.~~ Shipped: self-contained VSIX on GitHub Releases
   (bundled runtime + MCP server, editor-as-Node, MCP auto-registration on activation).
   Still open: VS Code Marketplace listing so install is one click inside the editor.
3. ~~Security hardening.~~ Token-file isolation shipped (`YOO_REQUIRE_TOKEN=1`). Still open:
   tighter CSP review and a documented threat model for multi-user machines.

### Medium value
4. **Better neural voices.** More voices/languages, faster cold start, smaller first download than
   the current ~94 MB.
5. **Optional lip-sync worker (MuseTalk-style).** An opt-in local worker for stronger mouth sync on
   raster avatars; keep the SVG rig as the zero-dependency default.
6. **Cross-platform polish.** Verify audio/mic and launcher paths on macOS and Linux beyond CI.
7. **JetBrains build & publish.** `apps/jetbrains` is source-complete; add a CI build, verify the
   JCEF window against a live runtime, and list it.
8. **Marketplace / registry listing.** A path to an MCP registry entry and/or VS Code Marketplace
   once packaging lands (no publish is done here).

### Lower value / later

8. **Telemetry-off privacy posture (explicit).** Yoo already sends nothing to analytics; document
   and add a visible "no telemetry" statement and a self-audit checklist.
9. **Multiple avatars / richer scenes** and per-project presence presets.
10. **Configurable accent even without an editor** (color picker in the UI) for the browser path.
11. **Multiple concurrent calls.** Today is deliberately one UI, one paired host, one call. A new
    localhost attach replaces the previous host. Multi-session would need per-call routing in the
    runtime, protocol v3, and panel affordances — a redesign, not a patch.

## Non-goals

- Replacing or driving the IDE's coding agent, or requiring a user API key.
- Claiming Cursor can run a fully hands-free voice loop from an idle agent — MCP tools are
  agent-invoked, so Cursor replies while you are in an agent turn. The VS Code adapter is the
  fuller hands-free path.
