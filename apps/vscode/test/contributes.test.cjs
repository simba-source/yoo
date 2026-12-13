"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const pkg = require("../package.json");

/**
 * Cursor 3.x contribution rules that produced the Explorer errors:
 * - secondarySidebar is rejected ("reserved for Cursor's agent UI")
 * - a view whose container was not registered is moved into Explorer
 * - container ids may only use letters, digits, "_" and "-"
 */
function contributionErrors(manifest) {
  const errors = [];
  const containers = manifest.contributes?.viewsContainers || {};
  const declared = new Set();
  for (const [location, list] of Object.entries(containers)) {
    if (location === "secondarySidebar" || location === "auxiliarybar") {
      errors.push(`View containers cannot be contributed to ${location}`);
    }
    if (location === "activitybar") errors.push("activitybar places Call on the left");
    if (!Array.isArray(list)) {
      errors.push("views containers must be an array");
      continue;
    }
    for (const container of list) {
      if (typeof container?.id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(container.id)) {
        errors.push("property 'id' is mandatory and must be of type 'string'");
      } else declared.add(container.id);
    }
  }
  for (const [id, views] of Object.entries(manifest.contributes?.views || {})) {
    if (!declared.has(id)) errors.push(`View container '${id}' does not exist`);
    if (!Array.isArray(views)) continue;
    for (const view of views) {
      if (typeof view?.id !== "string" || !view.id) {
        errors.push("property 'id' is mandatory and must be of type 'string'");
      }
      if (typeof view?.name !== "string" || !view.name) errors.push("property 'name' is mandatory");
    }
  }
  return errors;
}

test("call contributions do not recreate the Explorer errors", () => {
  assert.deepEqual(contributionErrors(pkg), []);
  assert.equal(pkg.contributes.viewsContainers, undefined);
  assert.equal(pkg.contributes.views, undefined);
  const call = pkg.contributes.commands.find((command) => command.command === "yoo.openBesideAgents");
  assert.equal(call.title, "Call to Agent");
  assert.equal(typeof call.icon, "string");
  const title = pkg.contributes.menus["editor/title"];
  assert.ok(title.some((item) => item.command === "yoo.openBesideAgents" && typeof item.command === "string"));
  assert.equal(title.some((item) => item.id === undefined && !item.command), false);
});

test("the broken aux container would still be reported", () => {
  const broken = {
    contributes: {
      viewsContainers: { secondarySidebar: [{ id: "yoo.aux", title: "Yoo", icon: "media/yoo.svg" }] },
      views: { "yoo.aux": [{ id: "yoo.panel.aux", name: "Call" }] },
    },
  };
  const errors = contributionErrors(broken);
  assert.ok(errors.some((error) => error.includes("secondarySidebar")));
  assert.ok(errors.some((error) => error.includes("property 'id' is mandatory")));
});
