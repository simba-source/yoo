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

test("desk svg matches the existing companion paths", () => {
  const head = readFileSync(join(root, "apps/ui/src/BuddyHead.tsx"), "utf8");
  const desk = readFileSync(join(root, "apps/ui/src/BuddyDesk.tsx"), "utf8");
  const avatar = readFileSync(join(root, "apps/ui/src/YooAvatar.tsx"), "utf8");
  const sources = head + desk + avatar;
  const signatures = [
    "M210 131Q187 85 202 30Q206 14 224 21Q264 37 282 78Z",
    "M287 61Q300 57 303 60L301 85Q292 104 287 61M311 59H329Q320 136 311 59M337 60L353 61Q348 104 339 85Z",
    "rotate(28 263 162)",
    'cx="235" cy="82" r="46"',
    "M18 7H288L307 47Q310 61 297 61H5Q-6 61 -4 47Z",
    "M63 27A23 23 0 1 0 85 60A26 26 0 0 1 63 27",
    "M207 316Q201 224 320 223Q439 224 433 316",
    "M-1 15Q-16 -45 27 -86Q53 -30 -1 15",
    "M-33 9H33V47Q33 68 0 68Q-33 68 -33 47Z",
    "M303 205Q320 219 337 205",
    "M171 147Q171 136 181 136",
  ];
  const pip = buddy.stageSvg("pip", "stage");
  const nori = buddy.stageSvg("nori", "stage");
  const mochi = buddy.stageSvg("mochi", "stage");
  const dot = buddy.stageSvg("dot", "stage");
  assert.match(pip, /viewBox="0 0 640 416"/);
  assert.match(pip, /aria-label="Pip at the desk"/);
  assert.doesNotMatch(pip, /viewBox="0 0 200 200"/);
  assert.equal(new Set([pip, nori, mochi, dot]).size, 4);
  assert.match(pip, /M210 131Q187 85/);
  assert.doesNotMatch(pip, /cx="235" cy="82" r="46"/);
  assert.match(nori, /translate\(-6 13\) rotate\(-7 235 96\)/);
  assert.match(mochi, /cx="235" cy="82" r="46"/);
  assert.match(dot, /rotate\(28 263 162\)/);
  for (const signature of signatures) {
    assert.ok(sources.includes(signature), signature);
    const picture = signature.includes("rotate(28") ? dot
      : signature.includes('r="46"') ? mochi
      : signature.includes("M287 61") ? nori
      : pip;
    assert.ok(picture.includes(signature), signature);
  }
  assert.match(buddy.thumbSvg("pip", "thumb-pip"), /viewBox="150 8 340 260"/);
});

test("prompt selects one existing buddy and does not invent art", () => {
  assert.equal(buddy.buddyMatchingPrompt("a peach fox with headphones"), "pip");
  assert.equal(buddy.buddyMatchingPrompt("mint cat"), "nori");
  assert.equal(buddy.buddyMatchingPrompt("honey bear"), "mochi");
  assert.equal(buddy.buddyMatchingPrompt("lilac panda"), "dot");
  assert.equal(buddy.buddyMatchingPrompt("a blue owl astronaut"), undefined);
  assert.equal(buddy.buddyMatchingPrompt("cat and bear"), undefined);
  const avatars = readFileSync(join(root, "apps/ui/src/avatars.ts"), "utf8");
  assert.ok(avatars.includes(buddy.GENERATE_NOTE));
  assert.match(buddy.GENERATE_NOTE, /no local image model/);
});

test("raster guard accepts png data urls only", () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  assert.equal(buddy.isRasterUrl(`data:image/png;base64,${png.toString("base64")}`), true);
  assert.equal(buddy.isRasterUrl("data:image/svg+xml;base64,PHN2Zw=="), false);
  assert.equal(buddy.isRasterUrl("https://example.com/pip.png"), false);
});

test("call panel renders the desk picker instead of the smiley", () => {
  const panel = new YooPanel({ extensionUri: { fsPath: join(__dirname, "..") } }, {
    Uri: { joinPath: (...parts) => parts.join("/") },
  }, {});
  const html = panel.html({ cspSource: "https://webview.test" });
  assert.match(html, /viewBox="0 0 640 416"/);
  assert.match(html, /buddy-stage/);
  assert.match(html, /Choose your desk buddy/);
  for (const label of ["Pip, Peach fox", "Nori, Mint cat", "Mochi, Honey bear", "Dot, Lilac panda", "Upload", "Generate"]) {
    assert.ok(html.includes(label), label);
  }
  assert.doesNotMatch(html, /viewBox="0 0 200 200"/);
  assert.match(html, /img-src data:/);
  assert.match(html, /yoo-blink/);
  assert.match(html, /replace\(\/\\\.\[\^\.\]\+\$\//);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2);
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
