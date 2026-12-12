# Talk to Copilot through Yoo

Yoo's local extension uses a model you choose through VS Code's `vscode.lm` API. It doesn't take over a Copilot Chat thread, run Agent mode, or need a Copilot token or API key. The bridge is local; **Copilot inference is not offline**. Your plan, usage limits, organization policies and normal VS Code consent still apply.

## Connect

Use desktop VS Code 1.95 or newer with Copilot enabled and signed in. The extension itself is plain CommonJS: no install, build, settings or Marketplace package. Start the built Yoo runtime (`pnpm start` from the repository root) and open `http://127.0.0.1:7420` in one browser tab.

1. From the Yoo repository root run `pnpm host`, or launch directly in PowerShell:

   ```powershell
   code --new-window --extensionDevelopmentPath="$PWD\apps\vscode"
   ```

2. In that **Extension Development Host** window, open a trusted local project. Only trust projects you recognize. Restricted Mode, virtual workspaces and remote windows aren't supported.
3. Run **Yoo: Connect** from the Command Palette. Explicitly pick a folder, even for a single-folder project. Choose **Chat** or **Coding**, allow VS Code's Copilot access prompt if appropriate, then choose a model. For Coding, choose one that supports tool calls.
4. In Yoo choose **VS Code · automatic** → **Get pairing code**. Paste that single-use code into the VS Code prompt within two minutes. Verify the folder name and mode in Yoo before starting a call. Use **Start without mic** to try typed messages first.
5. Try “Remember that my test value is 42,” then “What was my test value?” Hang up to clear the call history. The pairing remains available for another call. Click the **Yoo** status bar item or run **Yoo: Disconnect** to stop polling. Disconnect and pair again to change the folder, model or mode.

## What you approve

**Chat** sends text only. No editor tools are offered, and unsolicited tool calls are rejected.

**Coding** can answer normally or use two private tools, in order. To try them, focus a small, non-sensitive text file inside the selected folder before sending a turn. Ask for a specific small change, for example “In the current file change the unique label `Hello` to `Welcome`.”

1. **Share Once**: a VS Code modal identifies the active file. Approving shares the whole editor buffer, including unsaved changes, with the selected Copilot model for this turn. The file must exist locally inside the selected folder, including after resolving links, and contain at most 32,000 characters and no NULs. Declining means the extension doesn't read the buffer.
2. **Apply Once**: a separate modal shows the file, line, column and complete quoted before/after text. `\n` means a newline and `\t` a tab. Review both strings before accepting. One unique, nonempty literal match may be replaced, with at most 300 characters per input string; oversized reviews are rejected, not truncated. The editor, document version, trust, folder, resolved target and turn must still be valid. **Auto Save must be off** for edits; Yoo never changes that setting.

There is no “always allow.” Dismiss either dialog to decline. The model can't supply paths, run commands, invoke other extensions' tools or trigger changes by printing instructions. An approved edit uses the editor's normal undo stack. Yoo never saves it. Review it in VS Code, then undo or save it yourself. Other extensions and your own actions can still change or save the document.

## Data and failure behavior

- Pairing sends the one-time code, folder **name** and mode to `http://127.0.0.1:7420/host` only. The extension keeps the returned bearer token in memory, doesn't follow redirects and doesn't write logs or credentials. Use only a runtime you trust on your machine.
- Final speech transcripts and typed turns go to Copilot. The last 12 acknowledged user/assistant exchanges provide context within a call. Raw tool results aren't added to later turns. Approved text may be sent in more than one model request during that turn; model replies can quote sensitive content. Replies go to Yoo as captions and may be spoken aloud. Don't share secrets. Browser speech services may also process data remotely.
- One turn uses at most three model requests. Tool use isn't guaranteed. If no models appear, check Copilot sign-in, consent and policy in the development window. If a turn fails, check quota, model tool support and context size; a new call clears history. Replies over 16,000 characters fail instead of being silently truncated.
- Polls continue about every 500 ms during inference and approvals. Cancel, hangup, a changed turn or disconnect cancels outstanding work. A native dialog may remain visible; dismiss it. Late approvals are ignored. Cancellation can't retract data already sent or undo an edit already submitted. A failed final answer doesn't imply that an approved edit failed.
- Stale requests (409) don't advance history. An expired pairing (401), lost runtime or workspace folder change stops the session. Get a fresh code and reconnect. If the host exits unexpectedly, its runtime lease expires after 15 seconds.

## Offline verification

From the repository root, with Node.js 22+:

```powershell
node --test apps/vscode/test/adapter.test.cjs apps/vscode/test/host.test.cjs
```

The tests use fake VS Code, editor, streaming model and HTTP objects. They don't open sockets, launch VS Code or contact Copilot. They can't verify your account, consent UI, model availability or live tool behavior.

## VS Code references

- [Language Model API](https://code.visualstudio.com/api/extension-guides/ai/language-model): user-initiated selection, Copilot consent, streaming, quotas and deterministic testing.
- [VS Code 1.95: tools for language models](https://code.visualstudio.com/updates/v1_95#_tools-for-language-models) and [LanguageModelChatRequestOptions](https://code.visualstudio.com/api/references/vscode-api#LanguageModelChatRequestOptions): stable private tools and assistant tool calls followed by user tool results. [Microsoft's sample](https://github.com/microsoft/vscode-extension-samples/blob/main/chat-sample/src/toolsPrompt.tsx) also ends a tool round with a regular user message.
- [Workspace Trust](https://code.visualstudio.com/api/extension-guides/workspace-trust), [modal message options](https://code.visualstudio.com/api/references/vscode-api#MessageOptions) and [TextEditor.edit](https://code.visualstudio.com/api/references/vscode-api#TextEditor): workspace restrictions, confirmations and editor operations.
