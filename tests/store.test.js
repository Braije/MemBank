import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPathGuard, PathError } from "../src/paths.js";
import { createStore } from "../src/store.js";

const roots = [];

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "membank-store-"));
  roots.push(root);
  const guard = await createPathGuard(root);
  return { root, store: createStore(guard) };
}

afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop(), { recursive: true, force: true });
});

describe("store", () => {
  test("creates, reads, replaces and appends", async () => {
    const { store } = await setup();

    const created = await store.create("projects/demo/index.md", "# Demo\n\nhello\n");
    expect(created.path).toBe("projects/demo/index.md");
    expect((await store.read("projects/demo/index.md")).content).toBe("# Demo\n\nhello\n");

    const replaced = await store.update("projects/demo/index.md", { oldText: "hello", newText: "world" });
    expect(replaced.replaced).toBe(1);
    expect((await store.read("projects/demo/index.md")).content).toBe("# Demo\n\nworld\n");

    await store.update("projects/demo/index.md", { append: "tail" });
    expect((await store.read("projects/demo/index.md")).content).toBe("# Demo\n\nworld\ntail");
  });

  test("refuses to overwrite without the flag", async () => {
    const { store } = await setup();
    await store.create("projects/demo/index.md", "one");
    await expect(store.create("projects/demo/index.md", "two")).rejects.toThrow("already exists");
    await store.create("projects/demo/index.md", "two", { overwrite: true });
    expect((await store.read("projects/demo/index.md")).content).toBe("two");
  });

  test("requires replaceAll for an ambiguous fragment", async () => {
    const { store } = await setup();
    await store.create("notes.md", "a a");
    await expect(store.update("notes.md", { oldText: "a", newText: "b" })).rejects.toThrow("matches 2 times");
    await store.update("notes.md", { oldText: "a", newText: "b", replaceAll: true });
    expect((await store.read("notes.md")).content).toBe("b b");
  });

  test("reads a line range", async () => {
    const { store } = await setup();
    await store.create("lines.md", "a\nb\nc\n");
    const page = await store.read("lines.md", { offset: 2, limit: 1 });
    expect(page.content).toBe("b");
    expect(page.totalLines).toBe(3);
    expect(page.returnedLines).toBe(1);
  });

  test("lists by depth", async () => {
    const { store } = await setup();
    await store.create("projects/demo/index.md", "x");
    const shallow = await store.list("projects", 1);
    expect(shallow.entries.map((entry) => entry.path)).toEqual(["projects/demo"]);
    const deep = await store.list("projects", 2);
    expect(deep.entries.map((entry) => entry.path)).toEqual(["projects/demo", "projects/demo/index.md"]);
    expect(deep.entries[1].type).toBe("file");
  });

  test("searches case-insensitively with path scope and line numbers", async () => {
    const { store } = await setup();
    await store.create("projects/demo/ai-context.md", "# Demo\n\n- Decision: BUN runtime\n");
    await store.create("temp/notes.md", "bun scratch\n");

    const scoped = await store.search("projects/demo", { query: "bun" });
    expect(scoped).toEqual({
      path: "projects/demo",
      query: "bun",
      matches: [{ path: "projects/demo/ai-context.md", line: 3, text: "- Decision: BUN runtime" }],
      truncated: false,
    });

    const all = await store.search("", { query: "bun" });
    expect(all.matches.map((match) => match.path)).toEqual(["projects/demo/ai-context.md", "temp/notes.md"]);
  });

  test("limits search results and reports truncation", async () => {
    const { store } = await setup();
    await store.create("notes.md", "match\nmatch\nmatch\n");

    const page = await store.search("notes.md", { query: "match", limit: 2 });
    expect(page.matches.length).toBe(2);
    expect(page.truncated).toBe(true);

    const exact = await store.search("notes.md", { query: "match", limit: 3 });
    expect(exact.matches.length).toBe(3);
    expect(exact.truncated).toBe(false);
  });

  test("skips binary and oversized files in search", async () => {
    const { store } = await setup();
    await store.create("big.md", "match\n".repeat(174764));
    await store.create("bin.md", "match\0match");
    await store.create("ok.md", "match\n");

    const result = await store.search("", { query: "match" });
    expect(result.matches).toEqual([{ path: "ok.md", line: 1, text: "match" }]);
  });

  test("rejects an empty query and a missing search scope", async () => {
    const { store } = await setup();
    await expect(store.search("", { query: "   " })).rejects.toThrow("query must not be empty");
    await expect(store.search("nope", { query: "x" })).rejects.toThrow('Path not found: "nope".');
    await expect(store.search("../escape", { query: "x" })).rejects.toBeInstanceOf(PathError);
  });

  test("deletes files and folders", async () => {
    const { store } = await setup();
    await store.create("projects/demo/index.md", "x");
    await expect(store.remove("projects")).rejects.toThrow();
    const removed = await store.remove("projects", { recursive: true });
    expect(removed.deleted).toBe(true);
    expect((await store.list("", 1)).entries).toEqual([]);
  });

  test("rejects an escaping path", async () => {
    const { store } = await setup();
    await expect(store.create("../escape.md", "x")).rejects.toBeInstanceOf(PathError);
  });
});
