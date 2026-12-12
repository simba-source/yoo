import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { WebSocketServer, type WebSocket } from "ws";
import { HostEvent, UiEvent } from "@yoo/protocol";
import { runtimePort, runtimeUrl } from "@yoo/shared";
import { Conversation, Rejected } from "./conversation.js";

const base = runtimeUrl();
const host = new URL(base).host;
const types: Record<string, string> = {
  js: "text/javascript", css: "text/css", html: "text/html", wasm: "application/wasm",
  bin: "application/octet-stream", json: "application/json", onnx: "application/octet-stream",
  mjs: "text/javascript", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2",
};
const wss = new WebSocketServer({ noServer: true, maxPayload: 32_768 });
let owner: WebSocket | undefined;
const calls = new Conversation(session => {
  if (owner?.readyState === 1) owner.send(JSON.stringify({ session }));
});
setInterval(() => calls.tick(), 500).unref();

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
    if (req.headers.origin !== undefined || req.headers["sec-fetch-site"] ||
        req.headers["content-type"]?.split(";")[0] !== "application/json") {
      return json(403, { error: "host_only" });
    }
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 98_304) throw new Rejected(413);
        chunks.push(chunk);
      }
      const event = HostEvent.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      return json(200, calls.host(event, req.headers.authorization));
    } catch (err) {
      return json(err instanceof Rejected ? err.status : 400, { error: "rejected" });
    }
  }
  if (req.method === "GET" && req.url === "/health") return json(200, { service: "yoo", protocol: 2 });
  // Only serve the built app. No general-purpose filesystem or session routes.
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
    if (owner) return ws.close(4001, "Yoo is already open");
    owner = ws;
    calls.reset();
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
      calls.reset();
    });
  });
});
server.on("error", (err: NodeJS.ErrnoException) => {
  console.error(err.code === "EADDRINUSE"
    ? `${base} is occupied. End any active call and stop the old runtime before starting Yoo.`
    : `Could not start Yoo: ${err.code}`);
  process.exitCode = 1;
});
server.listen(runtimePort(), "127.0.0.1", () => console.log(`Open ${base} in Chrome or Edge`));
