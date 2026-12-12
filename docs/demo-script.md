# Try Yoo

Follow the [setup](../README.md). For a quiet test start with **Device** and **Start without mic**. Confirm **Runtime online** alone cannot start a call. After pairing VS Code in Chat mode, verify the selected folder name.

1. Type “Remember that my sample project is called Orchid.” Wait for the agent caption. Ask “What did I name it?” No manual listen command should be needed.
2. Ask for a longer answer and click **Interrupt**. Audio should stop and the next message should still work. Click **Hang up**. Start another call; the previous transcript should be gone.
3. Preview Pip and allow the neural download. Start a voice call in Chrome or Edge, grant microphone permission only if appropriate, and repeat step 1 aloud. Check that recognition pauses during speech and the mouth follows sound. Try mute, speaker-off, reduced motion and a narrow window.
4. Disconnect and pair in Coding mode using a tool-capable model. Focus a disposable, non-sensitive local text file in the selected folder. Request a unique short replacement. First decline sharing, then repeat and review the share and edit separately. Check the file, undo the unsaved edit and disconnect. See [constraints](vscode.md).

## Reproducible checks

From a fresh install:

```sh
pnpm typecheck
pnpm build
pnpm test
pnpm test:browser
```

The default tests do not use your account or microphone. They exercise the runtime, real stdio MCP, queued turns, cancellation and stale writes, editor permission checks with a fake VS Code API, and voice timing with doubles. The browser suite launches a clean headless Edge (Windows) or Chrome (elsewhere), with a separate loopback port. It drives the production UI, real WebSocket, HTTP and VS Code polling adapter with simulated speech input, model and device playback, and checks narrow layout and reduced motion. Set `YOO_BROWSER=chrome` or `msedge` to select your installed browser.

Optional PowerShell checks:

```powershell
$env:YOO_VERIFY_VOICE = "1"
pnpm test:browser
Remove-Item Env:YOO_VERIFY_VOICE
```

This downloads the real model in a fresh browser context and checks for non-silent PCM scheduled for playback and an open mouth pose. It does not rate voice quality or verify a physical speaker. Set `YOO_SCREENSHOT=1` to regenerate the README image of the unpaired setup screen. Real VS Code activation, sign-in, model access, editor dialogs and acoustic performance require the manual checks above.
