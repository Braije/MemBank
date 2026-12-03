import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPathGuard, PathError } from "../src/paths.js";

const roots = [];

async function makeRoot() {
  const root = await mkdtemp(join(tmpdir(), "membank-paths-"));
  roots.push(root);
  return root;
}

afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop(), { recursive: true, force: true });
});

describe("path guard", () => {
  test("resolves a bank-relative file", async () => {
    const root = await makeRoot();
    await mkdir(join(root, "projects", "demo"), { recursive: true });
    await writeFile(join(root, "projects", "demo", "index.md"), "hi");
    const guard = await createPathGuard(root);

    const result = await guard.resolve("projects/demo/index.md");
    expect(result.path).toBe("projects/demo/index.md");
    expect(result.absolute).toBe(join(root, "projects", "demo", "index.md"));
  });

  test("allows the root only when requested", async () => {
    const guard = await createPathGuard(await makeRoot());
    await expect(guard.resolve("")).rejects.toBeInstanceOf(PathError);
    expect((await guard.resolve("", { allowRoot: true })).path).toBe("");
  });

  test.each([
    ["../escape"],
    ["projects/../../escape"],
    ["C:\\Windows\\win.ini"],
    ["/etc/passwd"],
    ["\\\\server\\share\\file"],
    ["a:b"],
    ["CON"],
    ["trailing./file"],
    ["trailing /file"],
  ])("rejects %p", async (input) => {
    const guard = await createPathGuard(await makeRoot());
    await expect(guard.resolve(input)).rejects.toBeInstanceOf(PathError);
  });

  test("rejects a path that escapes through a link", async () => {
    const root = await makeRoot();
    const outside = await makeRoot();
    await writeFile(join(outside, "secret.txt"), "secret");
    try {
      await symlink(outside, join(root, "link"), process.platform === "win32" ? "junction" : "dir");
    } catch {
      return;
    }
    const guard = await createPathGuard(root);
    await expect(guard.resolve("link/secret.txt")).rejects.toBeInstanceOf(PathError);
  });
});
