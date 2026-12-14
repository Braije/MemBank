import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server.js";

const PORT = 7788;
const roots = [];

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "membank-app-"));
  roots.push(root);
  const app = await createApp({ host: "127.0.0.1", port: PORT, root, maxBodyBytes: 1024 * 1024 });
  return { root, app };
}

afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop(), { recursive: true, force: true });
});

function post(app, payload, headers = {}) {
  return app.fetch(
    new Request(`http://127.0.0.1:${PORT}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    }),
  );
}

async function openSession(app, id = 100) {
  const response = await post(app, {
    jsonrpc: "2.0",
    id,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } },
  });
  return response.headers.get("Mcp-Session-Id");
}

function tool(app, name, args, session, id = 200) {
  return post(
    app,
    { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } },
    session ? { "Mcp-Session-Id": session } : {},
  );
}

describe("MCP app", () => {
  test("answers initialize and opens a session", async () => {
    const { app } = await setup();
    const response = await post(app, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } },
    });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.result.serverInfo.name).toBe("membank");
    expect(payload.result.protocolVersion).toBe("2025-06-18");
    expect(payload.result.capabilities.tools.listChanged).toBe(false);
    expect(payload.result.instructions).toContain("memory_project_use");
    expect(payload.result.instructions).toContain("update your memory");
    expect(payload.result.instructions).toContain("ai-context.md");
    expect(payload.result.instructions).toContain("INDEX.md is optional");
    expect(payload.result.instructions).toContain("memory_search");
    expect(response.headers.get("Mcp-Session-Id")).toBeTruthy();
  });

  test("falls back to the newest supported protocol version", async () => {
    const { app } = await setup();
    const response = await post(app, {
      jsonrpc: "2.0",
      id: 13,
      method: "initialize",
      params: { protocolVersion: "1999-01-01", capabilities: {}, clientInfo: { name: "test", version: "0" } },
    });
    const payload = await response.json();
    expect(payload.result.protocolVersion).toBe("2025-06-18");
  });

  test("accepts a notification without a body", async () => {
    const { app } = await setup();
    const response = await post(app, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
  });

  test("lists the nine tools", async () => {
    const { app } = await setup();
    const response = await post(app, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const payload = await response.json();
    expect(payload.result.tools.map((tool) => tool.name)).toEqual([
      "memory_list",
      "memory_read",
      "memory_search",
      "memory_create",
      "memory_update",
      "memory_delete",
      "memory_project_init",
      "memory_project_status",
      "memory_project_use",
    ]);
  });

  test("runs a CRUD cycle through tools/call", async () => {
    const { app } = await setup();

    const created = await (
      await post(app, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "memory_create", arguments: { path: "projects/demo/notes.md", content: "# Notes\n" } },
      })
    ).json();
    expect(created.result.isError).toBeUndefined();
    expect(JSON.parse(created.result.content[0].text).path).toBe("projects/demo/notes.md");

    const read = await (
      await post(app, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "memory_read", arguments: { path: "projects/demo/notes.md" } },
      })
    ).json();
    expect(read.result.content[0].text).toBe("# Notes\n");

    const updated = await (
      await post(app, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "memory_update",
          arguments: { path: "projects/demo/notes.md", oldText: "Notes", newText: "Demo" },
        },
      })
    ).json();
    expect(JSON.parse(updated.result.content[0].text).replaced).toBe(1);

    const listed = await (
      await post(app, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "memory_list", arguments: { path: "projects", depth: 2 } },
      })
    ).json();
    expect(JSON.parse(listed.result.content[0].text).entries.length).toBe(2);

    const removed = await (
      await post(app, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "memory_delete", arguments: { path: "projects", recursive: true } },
      })
    ).json();
    expect(JSON.parse(removed.result.content[0].text).deleted).toBe(true);
  });

  test("searches the bank through tools/call", async () => {
    const { app } = await setup();
    await tool(
      app,
      "memory_create",
      { path: "projects/demo/ai-context.md", content: "## Decisions\n\n- 2026-01-01: Choisir Bun.\n" },
      undefined,
      150,
    );
    const response = await (await tool(app, "memory_search", { query: "bun" }, undefined, 151)).json();
    const result = JSON.parse(response.result.content[0].text);
    expect(result.matches).toEqual([
      { path: "projects/demo/ai-context.md", line: 3, text: "- 2026-01-01: Choisir Bun." },
    ]);
    expect(result.truncated).toBe(false);
  });

  test("initialises a project through tools/call", async () => {
    const { app } = await setup();
    const created = await (
      await post(app, {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "memory_project_init",
          arguments: { name: "toTo", title: "Toto", description: "Demo project." },
        },
      })
    ).json();
    expect(created.result.isError).toBeUndefined();
    const summary = JSON.parse(created.result.content[0].text);
    expect(summary.project).toBe("toto");
    expect(summary.created).toBe(true);
    expect(summary.files).toEqual(["projects/toto/AGENTS.md", "projects/toto/ai-context.md"]);

    const read = await (
      await post(app, {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: { name: "memory_read", arguments: { path: "projects/toto/ai-context.md" } },
      })
    ).json();
    expect(read.result.content[0].text).toContain("Demo project.");
  });

  test("reports, creates and binds a project in the session", async () => {
    const { app } = await setup();
    const session = await openSession(app);

    const missing = await (await tool(app, "memory_project_status", { name: "demo" }, session, 101)).json();
    expect(JSON.parse(missing.result.content[0].text)).toMatchObject({ project: "demo", exists: false, kind: null });

    const noCurrent = await (await tool(app, "memory_project_status", {}, session, 102)).json();
    expect(JSON.parse(noCurrent.result.content[0].text)).toEqual({ current: null, path: null });

    const useMissing = await (await tool(app, "memory_project_use", { name: "demo" }, session, 103)).json();
    expect(useMissing.result.isError).toBe(true);
    expect(useMissing.result.content[0].text).toContain("does not exist");

    const created = await (await tool(app, "memory_project_init", { name: "demo" }, session, 104)).json();
    expect(JSON.parse(created.result.content[0].text).created).toBe(true);

    const again = await (await tool(app, "memory_project_init", { name: "DEMO" }, session, 105)).json();
    expect(JSON.parse(again.result.content[0].text)).toMatchObject({ project: "demo", exists: true, created: false });

    const used = await (await tool(app, "memory_project_use", { name: "demo" }, session, 106)).json();
    expect(JSON.parse(used.result.content[0].text)).toMatchObject({ current: "demo", exists: true });

    const current = await (await tool(app, "memory_project_status", {}, session, 107)).json();
    expect(JSON.parse(current.result.content[0].text)).toEqual({ current: "demo", path: "projects/demo" });
  });

  test("isolates the current project per session", async () => {
    const { app } = await setup();
    const first = await openSession(app, 110);
    const second = await openSession(app, 111);

    await tool(app, "memory_project_init", { name: "alpha" }, first, 112);
    await tool(app, "memory_project_use", { name: "alpha" }, first, 113);

    const status = await (await tool(app, "memory_project_status", {}, second, 114)).json();
    expect(JSON.parse(status.result.content[0].text).current).toBeNull();
  });

  test("requires a session to bind a project", async () => {
    const { app } = await setup();
    const response = await tool(app, "memory_project_use", { name: "demo" }, undefined, 120);
    const payload = await response.json();
    expect(payload.result.isError).toBe(true);
    expect(payload.result.content[0].text).toContain("No active MCP session");
  });

  test("removes the session on DELETE", async () => {
    const { app } = await setup();
    const session = await openSession(app, 130);
    await tool(app, "memory_project_init", { name: "demo" }, session, 131);
    await tool(app, "memory_project_use", { name: "demo" }, session, 132);

    const response = await app.fetch(
      new Request(`http://127.0.0.1:${PORT}/mcp`, {
        method: "DELETE",
        headers: { "Mcp-Session-Id": session },
      }),
    );
    expect(response.status).toBe(204);

    const status = await (await tool(app, "memory_project_status", {}, session, 133)).json();
    expect(JSON.parse(status.result.content[0].text).current).toBeNull();
  });

  test("returns tool errors as isError", async () => {
    const { app } = await setup();
    const response = await post(app, {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "memory_read", arguments: { path: "../escape.md" } },
    });
    const payload = await response.json();
    expect(payload.result.isError).toBe(true);
    expect(payload.result.content[0].text).toContain("bank root");
  });

  test("rejects an unknown tool with invalid params", async () => {
    const { app } = await setup();
    const response = await post(app, {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "memory_nope", arguments: {} },
    });
    const payload = await response.json();
    expect(payload.error.code).toBe(-32602);
  });

  test("serves health and rejects other verbs", async () => {
    const { app } = await setup();
    const health = await app.fetch(new Request(`http://127.0.0.1:${PORT}/health`));
    expect(health.status).toBe(200);
    expect((await health.json()).ok).toBe(true);

    const get = await app.fetch(new Request(`http://127.0.0.1:${PORT}/mcp`));
    expect(get.status).toBe(405);

    const missing = await app.fetch(new Request(`http://127.0.0.1:${PORT}/nope`));
    expect(missing.status).toBe(404);
  });

  test("rejects a foreign origin", async () => {
    const { app } = await setup();
    const response = await post(
      app,
      { jsonrpc: "2.0", id: 10, method: "ping" },
      { Origin: "http://evil.example" },
    );
    expect(response.status).toBe(403);
  });

  test("rejects a foreign host", async () => {
    const { app } = await setup();
    const response = await post(app, { jsonrpc: "2.0", id: 14, method: "ping" }, { Host: "evil.example" });
    expect(response.status).toBe(403);
  });

  test("reports parse and batch errors", async () => {
    const { app } = await setup();
    const parse = await post(app, "{");
    expect(parse.status).toBe(400);
    expect((await parse.json()).error.code).toBe(-32700);

    const batch = await post(app, "[]");
    expect(batch.status).toBe(400);
    expect((await batch.json()).error.code).toBe(-32600);
  });
});
