"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { findRuntimeEntry, ensureRuntime } = require("../runtime");

test("findRuntimeEntry resolves monorepo apps/runtime/dist", () => {
  const extensionPath = path.resolve(__dirname, "..");
  const entry = findRuntimeEntry(extensionPath);
  assert.ok(entry);
  assert.match(entry.replace(/\\/g, "/"), /apps\/runtime\/dist\/index\.js$/);
});

test("ensureRuntime short-circuits when health reports protocol 2", async () => {
  let spawned = 0;
  const request = (url, init, callback) => ({
    once() {},
    end() {
      const res = {
        statusCode: 200,
        setEncoding() {},
        async *[Symbol.asyncIterator]() { yield JSON.stringify({ service: "yoo", protocol: 2 }); },
      };
      callback(res);
    },
  });
  const result = await ensureRuntime(path.resolve(__dirname, ".."), {
    request,
    spawnProc: () => { spawned += 1; throw new Error("should not spawn"); },
  });
  assert.deepEqual(result, { started: false, healthy: true });
  assert.equal(spawned, 0);
});
