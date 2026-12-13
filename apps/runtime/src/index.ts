import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { HostEvent, PanelEvent, TranscriptEvent, UiEvent } from "@yoo/protocol";
import { dataDir, runtimePort, runtimeUrl } from "@yoo/shared";
import { Conversation, Rejected } from "./conversation.js";
import { TranscriptStore } from "./transcripts.js";

const base = runtimeUrl();
const host = new URL(base).host;
const types: Record<string, string> = {
  js: "text/javascript", css: "text/css", html: "text/html", wasm: "application/wasm",
  bin: "application/octet-stream", json: "application/json", onnx: "application/octet-stream",
  mjs: "text/javascript", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2",
};
const wss = new WebSocketServer({ noServer: true, maxPayload: 32_768 });
let owner: WebSocket | undefined;
let panelOwner = false;
const transcripts = new TranscriptStore();
// Local transcripts are on by default; YOO_TRANSCRIPTS=0 disables recording (reads still work).
const transcribe = process.env.YOO_TRANSCRIPTS !== "0";
const calls = new Conversation(
  session => {
    if (owner?.readyState === 1) owner.send(JSON.stringify({ session }));
  },
  Date.now,
  (callId, role, text) => {
    if (transcribe) transcripts.record(callId, role, text);
  },
);
setInterval(() => calls.tick(), 500).unref();

/**
 * Optional stricter local isolation: with YOO_REQUIRE_TOKEN=1 the runtime writes a
 * per-install token to <dataDir>/runtime.token (mode 0600) and every /host, /ui and
 * /transcripts call must repeat it as X-Yoo-Token. Local processes (MCP, extension)
 * read the file; other users on the machine cannot. /health stays open; /ws keeps
 * its same-origin check so the debug page still works.
 */
const apiToken = process.env.YOO_REQUIRE_TOKEN === "1" ? randomBytes(24).toString("hex") : "";
if (apiToken) {
  const file = join(dataDir(), "runtime.token");
  void mkdir(dataDir(), { recursive: true, mode: 0o700 })
    .then(() => writeFile(file, `${apiToken}\n`, { mode: 0o600 }))
    .catch(() => console.error("Yoo could not write the runtime token file; token auth is on but unreadable."));
}
function tokenOk(req: import("node:http").IncomingMessage) {
  return !apiToken || req.headers["x-yoo-token"] === apiToken;
}

function readBody(req: import("node:http").IncomingMessage, limit: number) {
  return (async () => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw new Rejected(413);
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  })();
}

/** Same local-process guard used by /host: no browser Origin or Sec-Fetch. */
function hostOnly(req: import("node:http").IncomingMessage) {
  return req.headers.origin === undefined && !req.headers["sec-fetch-site"] &&
    req.headers["content-type"]?.split(";")[0] === "application/json";
}

const server = createServer(async (req, res) => {
  const json = (status: number, value: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Permissions-Policy", "microphone=(self), camera=()");
  res.setHeader("Content-Security-Policy", "frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== base)) {
    return json(403, { error: "origin" });
  }
  if (req.method === "POST" && req.url === "/host") {
    if (!hostOnly(req) || !tokenOk(req)) return json(403, { error: "host_only" });
    try {
      const event = HostEvent.parse(await readBody(req, 98_304));
      return json(200, calls.host(event, req.headers.authorization));
    } catch (err) {
      return json(err instanceof Rejected ? err.status : 400, { error: "rejected" });
    }
  }
  // IDE sidebar panel channel: Node extension claims the Call UI without a browser.
  if (req.method === "POST" && req.url === "/ui") {
    if (!hostOnly(req) || !tokenOk(req)) return json(403, { error: "host_only" });
    try {
      const event = PanelEvent.parse(await readBody(req, 98_304));
      if (event.op === "open") {
        // Sidebar always wins over the browser debug tab. Re-open is idempotent.
        if (panelOwner) return json(200, { session: calls.session() });
        if (owner) {
          const prev = owner;
          owner = undefined; // prevent close handler from releasing UI underneath us
          try { prev.close(4002, "Sidebar took over"); } catch { /* already gone */ }
        }
        panelOwner = true;
        calls.setUi(true);
        return json(200, { session: calls.session() });
      }
      if (!panelOwner) return json(401, { error: "no_panel" });
      if (event.op === "close") {
        panelOwner = false;
        calls.setUi(false);
        return json(200, { ok: true });
      }
      if (event.op === "poll") return json(200, { session: calls.session() });
      calls.ui(UiEvent.parse(event));
      return json(200, { session: calls.session() });
    } catch (err) {
      return json(err instanceof Rejected ? err.status : 400, { error: "rejected" });
    }
  }
  if (req.method === "GET" && req.url === "/health") return json(200, { service: "yoo", protocol: 2 });
  // Saved local call transcripts. Host-only and bearer-gated like /host replies.
  if (req.method === "POST" && req.url === "/transcripts") {
    if (!hostOnly(req) || !tokenOk(req)) return json(403, { error: "host_only" });
    try {
      const event = TranscriptEvent.parse(await readBody(req, 4_096));
      if (!calls.authorize(req.headers.authorization)) return json(401, { error: "pair_first" });
      if (event.op === "list") return json(200, { transcripts: await transcripts.list() });
      const lines = await transcripts.get(event.callId);
      return lines ? json(200, { callId: event.callId, lines }) : json(404, { error: "not_found" });
    } catch (err) {
      return json(err instanceof Rejected ? err.status : 400, { error: "rejected" });
    }
  }
  // Debug/fallback page only. Primary UX is the IDE sidebar panel.
  const path = req.url?.split("?")[0];
  const file = path === "/" ? "index.html"
    : path && /^\/assets\/[a-zA-Z0-9_.-]+\.[a-z0-9]+$/.test(path) ? path.slice(1) : "";
  const mime = types[file.split(".").pop() ?? ""];
  if (req.method === "GET" && mime) {
    try {
      const body = await readFile(new URL(`../../ui/dist/${file}`, import.meta.url));
      res.writeHead(200, { "Content-Type": mime });
      return res.end(body);
    } catch { /* missing build */ }
  }
  json(404, { error: "not_found" });
});

server.on("upgrade", (req, socket, head) => {
  if (req.url !== "/ws" || req.headers.host !== host || req.headers.origin !== base) {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => {
    ws.on("error", () => ws.terminate());
    if (owner || panelOwner) return ws.close(4001, "Yoo is already open");
    owner = ws;
    calls.setUi(true);
    ws.on("message", raw => {
      if (owner !== ws) return;
      try {
        calls.ui(UiEvent.parse(JSON.parse(String(raw))));
      } catch {
        ws.send(JSON.stringify({ error: "Invalid message. Send up to 4,000 characters." }));
      }
    });
    ws.on("close", () => {
      if (owner !== ws) return;
      owner = undefined;
      calls.setUi(false);
    });
  });
});
server.on("error", (err: NodeJS.ErrnoException) => {
  console.error(err.code === "EADDRINUSE"
    ? `${base} is occupied. End any active call and stop the old runtime before starting Yoo.`
    : `Could not start Yoo: ${err.code}`);
  process.exitCode = 1;
});
server.listen(runtimePort(), "127.0.0.1", () => {
  console.log(`Yoo runtime on ${base} · open the Yoo sidebar in VS Code/Cursor (debug UI also at ${base})`);
});
