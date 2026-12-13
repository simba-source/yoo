"use strict";

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { ensureRuntime } = require("./runtime");

const UI = "http://127.0.0.1:7420/ui";
const HOST = "http://127.0.0.1:7420/host";

/** Optional loopback API token (YOO_REQUIRE_TOKEN=1). Local processes read the 0600 file. */
function runtimeToken() {
  try {
    if (process.env.YOO_RUNTIME_TOKEN) return process.env.YOO_RUNTIME_TOKEN.trim();
    const dir = process.env.YOO_DATA_DIR || path.join(os.homedir(), ".yoo");
    return fs.readFileSync(path.join(dir, "runtime.token"), "utf8").trim();
  } catch {
    return "";
  }
}

/** POST JSON to a loopback Yoo endpoint. Never follows redirects or sends Origin. */
function post(url, body, headers = {}, request = http.request) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const token = runtimeToken();
    const req = request(url, {
      method: "POST",
      agent: false,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
        ...(token ? { "X-Yoo-Token": token } : {}),
        ...headers,
      },
      signal: AbortSignal.timeout(3500),
    }, async res => {
      let json = "";
      res.setEncoding("utf8");
      for await (const chunk of res) {
        json += chunk;
        if (json.length > 65536) {
          res.destroy();
          reject(Object.assign(new Error("Oversized response"), { status: res.statusCode }));
          return;
        }
      }
      let data;
      try { data = json ? JSON.parse(json) : {}; } catch {
        reject(Object.assign(new Error("Invalid JSON"), { status: res.statusCode }));
        return;
      }
      if (res.statusCode !== 200) {
        reject(Object.assign(new Error(data.error || "Yoo request rejected"), { status: res.statusCode, data }));
        return;
      }
      resolve(data);
    });
    req.once("error", reject);
    req.end(payload);
  });
}

/**
 * Owns the Call UI over HTTP `/ui` and can auto-attach a chat-model host over `/host`.
 * The webview never talks to the runtime directly.
 */
class PanelBridge {
  constructor({ request = http.request, onSession, onStatus, extensionPath, ensure = ensureRuntime } = {}) {
    this.request = request;
    this.onSession = onSession || (() => {});
    this.onStatus = onStatus || (() => {});
    this.extensionPath = extensionPath || "";
    this.ensure = ensure;
    this.open = false;
    this.token = "";
    this.timer = undefined;
    this.session = null;
  }

  async ensureOpen() {
    if (this.open) return this.session;
    try {
      await this.ensure(this.extensionPath, { request: this.request });
    } catch (error) {
      this.onStatus(error.message || "Yoo runtime unavailable.");
      throw error;
    }
    try {
      const { session } = await post(UI, { op: "open" }, {}, this.request);
      this.open = true;
      this.session = session;
      this.onSession(session);
      this.onStatus("");
      this.timer = setInterval(() => void this.poll(), 400);
      void this.poll();
      return session;
    } catch (error) {
      // One warm retry after auto-start race, then surface a calm status (never pnpm).
      if (error.status !== 409 && error.code !== "runtime_warming") {
        try {
          await this.ensure(this.extensionPath, { request: this.request });
          const { session } = await post(UI, { op: "open" }, {}, this.request);
          this.open = true;
          this.session = session;
          this.onSession(session);
          this.onStatus("");
          this.timer = setInterval(() => void this.poll(), 400);
          void this.poll();
          return session;
        } catch (retry) {
          error = retry;
        }
      }
      const text = error.status === 409
        ? "Call UI is busy. Close the other Yoo panel or browser tab, then reopen."
        : (error.message || "Yoo runtime unavailable. Reopen the Call panel.");
      this.onStatus(text);
      throw Object.assign(error, { message: text });
    }
  }

  async poll() {
    if (!this.open) return;
    try {
      const { session } = await post(UI, { op: "poll" }, {}, this.request);
      this.session = session;
      this.onSession(session);
    } catch (error) {
      if (error.status === 401) {
        this.open = false;
        clearInterval(this.timer);
        this.timer = undefined;
        try {
          await this.ensureOpen();
        } catch {
          this.onStatus("Panel lost the runtime. Reopen Yoo.");
        }
      }
    }
  }

  async send(event) {
    await this.ensureOpen();
    const { session } = await post(UI, event, {}, this.request);
    this.session = session;
    this.onSession(session);
    return session;
  }

  /** Attach without a pairing code once the panel owns the UI. */
  async attach({ workspace, mode }) {
    await this.ensureOpen();
    const result = await post(HOST, { op: "attach", workspace, mode }, {}, this.request);
    if (typeof result?.token !== "string" || !result.token.trim()) throw new Error("Invalid attach");
    this.token = result.token;
    await this.poll();
    return async (body, signal) => {
      const headers = {};
      if (body.op !== "attach") {
        if (!this.token) throw new Error("Not paired");
        headers.Authorization = `Bearer ${this.token}`;
        if (body.op === "disconnect") this.token = "";
      }
      return post(HOST, body, headers, this.request);
    };
  }

  async close() {
    clearInterval(this.timer);
    this.timer = undefined;
    if (!this.open) return;
    this.open = false;
    try { await post(UI, { op: "close" }, {}, this.request); } catch { /* runtime may already be gone */ }
    this.session = null;
    this.onSession(null);
  }
}

module.exports = { PanelBridge, post };
