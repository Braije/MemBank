import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import pkg from "../package.json" with { type: "json" };
import { loadConfig } from "./config.js";
import { createMcp } from "./mcp.js";
import { createPathGuard } from "./paths.js";
import { createProjects } from "./projects.js";
import { createSessions } from "./sessions.js";
import { createStore } from "./store.js";
import {
  failure,
  success,
  INTERNAL_ERROR,
  INVALID_REQUEST,
  PARSE_ERROR,
  RpcError,
} from "./rpc.js";

function allowedHosts(port) {
  return new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
}

function allowedOrigins(port) {
  return new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`]);
}

function isLocalRequest(request, port) {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  if (host !== "" && !allowedHosts(port).has(host)) return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  return allowedOrigins(port).has(origin.toLowerCase());
}

function textResponse(status, body, headers = {}) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...headers },
  });
}

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export async function createApp(config) {
  const info = await stat(config.root);
  if (!info.isDirectory()) throw new Error(`MEMBANK_ROOT is not a directory: ${config.root}`);

  const guard = await createPathGuard(config.root);
  const store = createStore(guard);
  const projects = createProjects({ guard });
  const sessions = createSessions();
  const mcp = createMcp({ store, projects, sessions });

  async function dispatch(message, sessionId) {
    if (Array.isArray(message)) {
      return { status: 400, payload: failure(null, INVALID_REQUEST, "Batch requests are not supported.") };
    }
    if (!message || typeof message !== "object" || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      return { status: 400, payload: failure(message?.id ?? null, INVALID_REQUEST, "Invalid JSON-RPC request.") };
    }
    if (!("id" in message)) {
      return { status: 202, payload: null };
    }
    try {
      const result = await mcp.handle(message.method, message.params ?? {}, sessionId);
      return { status: 200, payload: success(message.id, result), session: message.method === "initialize" };
    } catch (error) {
      if (error instanceof RpcError) {
        return { status: 200, payload: failure(message.id, error.code, error.message) };
      }
      console.error(`[membank] ${message.method} failed: ${error.message}`);
      return { status: 200, payload: failure(message.id, INTERNAL_ERROR, "Internal error.") };
    }
  }

  async function fetch(request) {
    if (!isLocalRequest(request, config.port)) return textResponse(403, "Forbidden.");
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      if (request.method !== "GET") return textResponse(405, "Method not allowed.", { Allow: "GET" });
      return jsonResponse({
        ok: true,
        name: pkg.name,
        version: pkg.version,
        root: config.root,
      });
    }

    if (url.pathname !== "/mcp") return textResponse(404, "Not found.");
    const sessionId = request.headers.get("mcp-session-id");
    if (request.method === "DELETE") {
      sessions.remove(sessionId);
      return new Response(null, { status: 204 });
    }
    if (request.method !== "POST") {
      return textResponse(405, "Method not allowed: use POST /mcp.", { Allow: "POST, DELETE" });
    }

    const body = await request.text();
    let message;
    try {
      message = JSON.parse(body);
    } catch {
      return jsonResponse(failure(null, PARSE_ERROR, "Parse error: the body is not valid JSON."), 400);
    }

    const outcome = await dispatch(message, sessionId);
    if (outcome.payload === null) return new Response(null, { status: outcome.status });

    const headers = { "Cache-Control": "no-store" };
    if (outcome.session) {
      const newSessionId = randomUUID();
      sessions.create(newSessionId);
      headers["Mcp-Session-Id"] = newSessionId;
    }
    return jsonResponse(outcome.payload, outcome.status, headers);
  }

  return { fetch, root: config.root, version: pkg.version };
}

if (import.meta.main) {
  try {
    const config = loadConfig();
    const app = await createApp(config);
    const server = Bun.serve({
      hostname: config.host,
      port: config.port,
      maxRequestBodySize: config.maxBodyBytes,
      fetch: app.fetch,
    });
    const stop = () => server.stop(true);
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    console.error(`[membank] ${pkg.version} listening on http://${config.host}:${server.port}/mcp (root: ${config.root})`);
  } catch (error) {
    console.error(`[membank] startup failed: ${error.message}`);
    process.exit(1);
  }
}
