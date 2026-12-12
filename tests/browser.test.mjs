import { test } from "node:test";
import { request } from "node:http";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { runtime } from "../apps/runtime/test/runtime.mjs";
import host from "../apps/vscode/host.js";
import modelAdapter from "../apps/vscode/model.js";

const channel = process.env.YOO_BROWSER ?? (process.platform === "win32" ? "msedge" : "chrome");
async function launch(t) {
  const { base } = await runtime(t);
  const browser = await chromium.launch({ channel });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
  page.setDefaultTimeout(6000);
  page.on("pageerror", error => assert.fail(error.message));
  return { base, page };
}

function speechDoubles() {
  window.SpeechRecognition = class {
    start() { window.mic = this; }
    abort() { window.mic = null; }
  };
  window.say = (transcript, isFinal = true) => window.mic.onresult({
    resultIndex: 0, results: { length: 1, item: () => ({ isFinal, item: () => ({ transcript }) }) },
  });
  window.spoken = [];
  Object.defineProperty(window, "speechSynthesis", {
    value: {
      getVoices: () => [{ localService: true, lang: "en-US" }],
      speak(utterance) {
        window.spoken.push(utterance.text);
        window.output = utterance;
        utterance.onstart();
      },
      cancel() { window.output = null; },
    },
  });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
}

test("browser final → paired VS Code adapter → model double → captions, playback and interruption", { timeout: 30000 }, async t => {
  const { base, page } = await launch(t);
  await page.addInitScript(speechDoubles);
  await page.goto(base);
  const button = name => page.getByRole("button", { name });
  await page.getByText("Runtime online").waitFor();
  await page.getByText("No agent paired").waitFor();
  assert.equal(await button("Start voice call").count(), 0);
  if (process.env.YOO_SCREENSHOT) {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
    await page.screenshot({ path: "docs/yoo.png", animations: "disabled", fullPage: true });
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    document.documentElement.scrollHeight > innerHeight && !document.getAnimations().length), true);
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.selectOption("#voice", "device");
  await button("Get pairing code").click();
  const code = await page.locator("output").innerText();
  const post = await host.pair({ mode: "chat", workspace: "sample", code },
    (_, init, callback) => request(`${base}/host`, init, callback));
  const prompts = [];
  const tokens = [];
  const held = Promise.withResolvers();
  const cancelled = Promise.withResolvers();
  class Text { constructor(value) { this.value = value; } }
  const vscode = {
    LanguageModelChatMessage: { User: text => ({ user: text }), Assistant: text => ({ assistant: text }) },
    LanguageModelTextPart: Text,
    CancellationTokenSource: class {
      token = { cancelled: false };
      cancel() { this.token.cancelled = true; cancelled.resolve(); }
      dispose() {}
    },
  };
  const model = {
    async sendRequest(messages, _options, token) {
      prompts.push(messages);
      tokens.push(token);
      const { user } = messages.at(-1);
      if (user === "fail") throw new Error("do not expose");
      if (user === "hold") {
        held.resolve();
        return new Promise(() => {});
      }
      return { stream: [new Text(`Heard ${user}`)] };
    },
  };
  const session = new host.Session(post, modelAdapter.copilot(vscode, { mode: "chat", model }), () => {});
  t.after(() => session.stop());
  session.start();
  await button("Start voice call").click();
  await page.waitForFunction(() => window.mic);
  await page.evaluate(() => window.say("draft", false));
  await page.locator(".interim").waitFor();
  assert.equal((await post({ op: "poll" })).turn, null);
  for (const text of ["first", "second"]) {
    await page.evaluate(value => window.say(value), text);
    await page.locator(".line.user").filter({ hasText: text }).waitFor();
    await page.locator(".agent").filter({ hasText: `Heard ${text}` }).waitFor();
    await page.waitForFunction(value => window.spoken.at(-1) === `Heard ${value}`, text);
    assert.equal(await page.evaluate(() => window.mic), null);
    await page.locator('.buddy-stage[data-talking="true"]').waitFor();
    if (text === "first") await page.evaluate(() => window.output.onend());
    else await button("Interrupt").click();
    await page.waitForFunction(() => !!window.mic);
  }
  assert.deepEqual(prompts[1].slice(-3), [{ user: "first" }, { assistant: "Heard first" }, { user: "second" }]);
  await page.evaluate(() => window.say("fail"));
  await page.locator(".line.user").filter({ hasText: "fail" }).waitFor();
  await page.getByText(/Copilot could not finish/).waitFor();
  await page.evaluate(() => window.say("hold"));
  await page.locator(".line.user").filter({ hasText: "hold" }).waitFor();
  await page.locator('[data-state="thinking"]').waitFor();
  await held.promise;
  assert.equal(tokens.length, 4);
  await button("Hang up").click();
  await button("Start voice call").waitFor();
  await cancelled.promise;
  assert.equal(tokens.at(-1).cancelled, true);
  assert.equal(await page.evaluate(() => window.mic), null);
  assert.deepEqual(await page.evaluate(() => window.spoken), ["Heard first", "Heard second"]);
});

test("Call UI matches the OS theme and a host-pushed editor theme", { timeout: 30000 }, async t => {
  const { base, page } = await launch(t);
  // Standalone (Cursor) path: the UI tracks the OS color scheme.
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(base);
  await page.getByText("Runtime online").waitFor();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");

  // A paired in-editor host pushes its real theme; the UI matches it and locks the toggle.
  await page.getByRole("button", { name: "Get pairing code" }).click();
  const code = await page.locator("output").innerText();
  const post = await host.pair({ mode: "chat", workspace: "sample", code },
    (_, init, callback) => request(`${base}/host`, init, callback));
  t.after(() => post({ op: "disconnect" }).catch(() => {}));
  await post({ op: "theme", kind: "light", accent: "#ff8800" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light" &&
    getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === "#ff8800");
  await page.getByText("Matches editor").waitFor();
  await post({ op: "theme", kind: "hc-dark" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark" &&
    document.documentElement.dataset.contrast === "high");
});

test("optional real neural preview produces audible PCM", { skip: !process.env.YOO_VERIFY_VOICE }, async t => {
  const { base, page } = await launch(t);
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const data = this.buffer.getChannelData(0);
      if (data.some(v => Math.abs(v) > 0.01)) window.hasAudio = true;
      return start.apply(this, args);
    };
  });
  page.on("requestfailed", request => console.log(new URL(request.url()).hostname, request.failure().errorText));
  page.on("response", response => {
    if (response.status() >= 400) console.log(new URL(response.url()).hostname, response.status());
  });
  await page.goto(base);
  await page.getByRole("button", { name: /Preview/ }).click();
  await page.waitForFunction(() => window.hasAudio || /unavailable|captions only/.test(document.body.innerText),
    undefined, { timeout: 160000 });
  assert.equal(await page.evaluate(() => window.hasAudio), true, await page.locator(".note").first().innerText());
  await page.locator('.buddy-stage [data-viseme]:not([data-viseme="0"])').waitFor();
});
