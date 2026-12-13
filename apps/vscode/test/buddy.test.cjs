"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const buddy = require("../buddy");
const { YooPanel } = require("../panel");

const root = join(__dirname, "..", "..", "..");
const norm = (value) => value.replace(/\r\n/g, "\n").trim();

test("muse stills are the call companions", () => {
  const ids = buddy.BUDDIES.map((option) => option.id);
  assert.deepEqual(ids, ["owl", "bear", "fox", "otter", "capy", "bot"]);
  assert.equal(buddy.DEFAULT_ID, "bear");
  for (const id of ids) {
    for (const file of ["desk-idle.jpg", "desk-typing.jpg", "facing-camera.jpg"]) {
      const path = join(root, "apps/vscode/media/avatars", id, file);
      const bytes = readFileSync(path);
      assert.ok(bytes.length > 1000, path);
      assert.equal(bytes[0], 0xff);
      assert.equal(bytes[1], 0xd8);
    }
  }
  assert.equal(buddy.POSE_FILES.desk_thinking, "desk-typing.jpg");
  assert.equal(buddy.poseForState("speaking"), "facing_camera");
  assert.equal(buddy.poseForState("listening"), "desk_idle");
  assert.equal(buddy.poseForState("thinking"), "desk_typing");
  const buttons = buddy.choiceButtons({ owl: "owl.jpg", bear: "bear.jpg" });
  assert.match(buttons, /data-buddy="owl"/);
  assert.match(buttons, /src="bear.jpg"/);
  assert.doesNotMatch(buttons, /<svg/);
});

test("prompt selects one existing still and does not invent art", () => {
  assert.equal(buddy.buddyMatchingPrompt("a speckled owl with headphones"), "owl");
  assert.equal(buddy.buddyMatchingPrompt("chubby bear"), "bear");
  assert.equal(buddy.buddyMatchingPrompt("desk fox"), "fox");
  assert.equal(buddy.buddyMatchingPrompt("river otter"), "otter");
  assert.equal(buddy.buddyMatchingPrompt("a capybara"), "capy");
  assert.equal(buddy.buddyMatchingPrompt("a small robot"), "bot");
  assert.equal(buddy.buddyMatchingPrompt("a blue owl astronaut and a bear"), undefined);
  assert.equal(buddy.buddyMatchingPrompt("cat and panda"), undefined);
  assert.match(buddy.GENERATE_NOTE, /no local image model/);
  assert.match(buddy.GENERATE_NOTE, /Owl, Bear, Fox, Otter, Capy, or Bot/);
});

test("raster guard accepts png data urls only", () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  assert.equal(buddy.isRasterUrl(`data:image/png;base64,${png.toString("base64")}`), true);
  assert.equal(buddy.isRasterUrl("data:image/svg+xml;base64,PHN2Zw=="), false);
  assert.equal(buddy.isRasterUrl("https://example.com/pip.png"), false);
});

test("call panel renders the muse stills instead of cartoon rigs", () => {
  const panel = new YooPanel({ extensionUri: { fsPath: join(__dirname, "..") } }, {
    Uri: { joinPath: (...parts) => ({ path: parts.join("/") }) },
  }, {});
  const html = panel.html({
    cspSource: "https://webview.test",
    asWebviewUri: (uri) => `https://webview.test${uri.path}`,
  });
  assert.match(html, /class="stage"/);
  assert.match(html, /Choose an avatar/);
  assert.match(html, /aria-label="Voice"/);
  assert.match(html, /Call to Agent/);
  assert.match(html, /class="stage-still"/);
  assert.match(html, /media\/avatars\/bear\/desk-idle\.jpg/);
  assert.match(html, /media\/avatars\/owl\/facing-camera\.jpg/);
  for (const label of ["Owl, Speckled owl", "Bear, Chubby bear", "Fox, Desk fox", "Otter, River otter", "Capy, Capybara", "Bot, Desk bot"]) {
    assert.ok(html.includes(label), label);
  }
  assert.doesNotMatch(html, /id="upload"/);
  assert.doesNotMatch(html, /id="generate"/);
  assert.doesNotMatch(html, /Copilot/i);
  assert.doesNotMatch(html, /viewBox="0 0 640 416"/);
  assert.doesNotMatch(html, /Pip|Nori|Mochi|Dot/);
  assert.match(html, /img-src https:\/\/webview\.test data:/);
  assert.match(html, /connect-agent/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 3);
  for (const [index, match] of scripts.entries()) {
    const file = join(tmpdir(), `yoo-panel-check-${index}.js`);
    writeFileSync(file, match[1]);
    const checked = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    assert.equal(checked.status, 0, checked.stderr);
  }
  const rig = norm(readFileSync(join(root, "apps/ui/src/buddy-rig.css"), "utf8"));
  const picker = norm(readFileSync(join(root, "apps/ui/src/buddy-picker.css"), "utf8"));
  const media = norm(readFileSync(join(__dirname, "..", "media", "buddy.css"), "utf8"));
  assert.ok(media.includes(rig));
  assert.ok(media.includes(picker));
});
