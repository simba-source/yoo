"use strict";

const http = require("node:http");
const endpoint = "http://127.0.0.1:7420/host";

/** The transport is injectable for offline tests; the endpoint is never configurable. */
async function pair({ code, workspace, mode }, request = http.request) {
  let token;
  async function post(body, signal) {
    const headers = { "Content-Type": "application/json" };
    if (body.op !== "pair") {
      if (!token) throw new Error("Not paired");
      headers.Authorization = `Bearer ${token}`;
      if (body.op === "disconnect") token = undefined;
    }
    const timeout = AbortSignal.timeout(3500);
    // Node's HTTP client doesn't follow redirects or attach browser Origin/cookie headers.
    const response = await new Promise((resolve, reject) => {
      const req = request(endpoint, {
        method: "POST", headers, agent: false,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      }, resolve);
      req.once("error", reject);
      req.end(JSON.stringify(body));
    });
    if (response.statusCode !== 200) {
      response.destroy();
      if (response.statusCode === 401) token = undefined;
      throw Object.assign(new Error("Yoo request rejected"), { status: response.statusCode });
    }
    response.setEncoding("utf8");
    let json = "";
    for await (const chunk of response) {
      json += chunk;
      if (json.length > 32768) throw new Error("Oversized response");
    }
    const data = JSON.parse(json);
    if (body.op !== "pair" && body.op !== "poll" && data?.ok !== true) {
      throw new Error("Invalid acknowledgement");
    }
    return data;
  }
  const result = await post({ op: "pair", code, workspace, mode });
  if (typeof result?.token !== "string" || !result.token.trim()) throw new Error("Invalid pairing");
  token = result.token;
  return post;
}

/**
 * One pairing, potentially many calls. Only acknowledged text exchanges survive a
 * turn. The poll loop never awaits the model, tool prompts or editor operations.
 * @typedef {{id: string, text: string}} Turn
 * @typedef {{user: string, assistant: string}} Exchange
 */
class Session {
  constructor(post, answer, onStop) {
    this.post = post;
    this.answer = answer;
    this.onStop = onStop;
    this.callId = null;
    /** @type {Exchange[]} */
    this.history = [];
    this.lifetime = new AbortController();
  }

  start() {
    this.timer = setInterval(() => this.poll(), 500);
    void this.poll();
  }

  cancelTurn() {
    this.current?.controller.abort();
    this.current = undefined;
  }

  /** Push the editor's color theme to the runtime so the Call UI can match it. Best effort. */
  reportTheme(theme) {
    if (this.lifetime.signal.aborted) return;
    void this.post({ op: "theme", ...theme }, this.lifetime.signal).catch(() => {});
  }

  async stop(message, unpaired = false) {
    if (this.lifetime.signal.aborted) return;
    clearInterval(this.timer);
    this.lifetime.abort();
    this.cancelTurn();
    this.call?.abort();
    this.history = [];
    this.onStop(message);
    if (!unpaired) {
      try { await this.post({ op: "disconnect" }); } catch { /* Runtime lease expires in 15s. */ }
    }
  }

  transportError(error) {
    const unpaired = error.status === 401;
    void this.stop(unpaired ? "Yoo pairing expired. Reconnect with a new code."
      : "Lost the Yoo runtime. Check that it is running and reconnect.", unpaired);
  }

  async poll() {
    const { signal } = this.lifetime;
    if (this.polling || signal.aborted) return;
    this.polling = true;
    try {
      const { callId, turn } = await this.post({ op: "poll" }, signal);
      if (signal.aborted) return;
      if (callId !== null && (typeof callId !== "string" || !callId)) throw new Error("Invalid call");
      if (turn !== null && (!callId || !turn || typeof turn.id !== "string" ||
          !turn.id || typeof turn.text !== "string")) throw new Error("Invalid turn");

      if (this.callId !== callId) {
        this.cancelTurn();
        this.call?.abort();
        this.call = callId ? new AbortController() : undefined;
        this.pendingReply = undefined;
        this.callId = callId;
        this.history = [];
      }
      if (turn && turn.id === this.current?.id) return;
      this.cancelTurn();
      if (turn) {
        const job = { id: turn.id, controller: new AbortController() };
        this.current = job;
        job.done = this.run(job, turn);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 409) this.cancelTurn();
      else this.transportError(error);
    } finally {
      this.polling = false;
    }
  }

  /** @param {Turn} turn */
  async run(job, turn) {
    const { signal } = job.controller;
    const { id } = turn;
    const send = async (body, requestSignal = signal) => {
      signal.throwIfAborted();
      try {
        await this.post({ ...body, id }, requestSignal);
      } catch (error) {
        if (error.status === 401) this.transportError(error);
        else if (error.status === 409) job.controller.abort();
        else if (!requestSignal.aborted) this.transportError(error);
        throw error;
      }
      requestSignal.throwIfAborted();
    };
    try {
      // A poll may see the next turn before the preceding reply's ACK. Only
      // the next model request waits for it; polling and cancellation never do.
      if (this.pendingReply) await this.pendingReply;
      signal.throwIfAborted();
      const state = (value) => send({ op: "state", state: value });
      const text = await this.answer(turn.text, this.history, signal, state);
      signal.throwIfAborted();
      this.pendingReply = job.done;
      await send({ op: "reply", text }, this.call.signal);
      this.history = [...this.history, { user: turn.text, assistant: text }].slice(-12);
    } catch {
      if (signal.aborted) return;
      try {
        await send({ op: "fail", message: "The agent could not finish. Check model access, quota and tool support." });
      } catch { /* send handles stale turns and transport failure. */ }
    }
  }
}

module.exports = { pair, Session };
