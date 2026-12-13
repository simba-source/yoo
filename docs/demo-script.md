# Try Yoo

Follow the [setup](../README.md). Primary surface: **Yoo: Call to Agent** (editor column beside the agent chat). The extension starts the runtime.

1. Open the Yoo panel. Connect an agent (**Yoo: Connect** or MCP `yoo_connect`). Press **Call**.
2. Type “Remember that my sample project is called Orchid.” Wait for the agent caption. Ask “What did I name it?”
3. Ask for a longer answer and click **Interrupt**. Audio should stop and the next message should still work. Click **Hang up**. Start another call; the previous transcript should be gone.
4. Optional: use the debug page at `http://127.0.0.1:7420` only for voice preview / advanced pairing diagnostics — not as the main demo.
5. Copilot Coding mode: focus a disposable local text file, request a unique short replacement, review Share Once / Apply Once. See [constraints](vscode.md).

## Reproducible checks

```sh
pnpm typecheck
pnpm build
pnpm test
pnpm test:browser
```

The default tests do not use your account or microphone. The browser suite exercises the **debug** UI plus WebSocket/HTTP doubles. Set `YOO_BROWSER=chrome` or `msedge` if needed.
