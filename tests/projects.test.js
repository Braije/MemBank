import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPathGuard } from "../src/paths.js";
import { createProjects, normalizeProjectName } from "../src/projects.js";

const roots = [];

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "membank-projects-"));
  roots.push(root);
  const guard = await createPathGuard(root);
  return { root, projects: createProjects({ guard }) };
}

afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop(), { recursive: true, force: true });
});

describe("project init", () => {
  test("normalises the name and creates the skeleton", async () => {
    const { root, projects } = await setup();
    const result = await projects.init({ name: "toTo" });

    expect(result.project).toBe("toto");
    expect(result.created).toBe(true);
    expect(result.path).toBe("projects/toto");
    expect(result.files).toEqual(["projects/toto/AGENTS.md", "projects/toto/ai-context.md"]);

    const agents = await readFile(join(root, "projects", "toto", "AGENTS.md"), "utf8");
    expect(agents).toContain("# AGENTS — toto");
    expect(agents).toContain("Project memory for toto.");
    expect(agents).toContain("projects/toto/");
    expect(agents).toContain("canonical state file");
    expect(agents).toContain("INDEX.md");
    expect(agents).toContain("YYYY-MM-DD");

    const context = await readFile(join(root, "projects", "toto", "ai-context.md"), "utf8");
    expect(context).toContain("# toto — working context");
    expect(context).toContain("## Current focus");
    expect(context).toContain("## Decisions");
    expect(context).toContain("## Open points");
  });

  test("uses the title and description", async () => {
    const { root, projects } = await setup();
    const result = await projects.init({
      name: "my project",
      title: "My Project",
      description: "Tracks the demo.",
    });

    expect(result.project).toBe("my-project");
    expect(result.title).toBe("My Project");

    const agents = await readFile(join(root, "projects", "my-project", "AGENTS.md"), "utf8");
    expect(agents).toContain("# AGENTS — My Project");
    expect(agents).toContain("Tracks the demo.");

    const context = await readFile(join(root, "projects", "my-project", "ai-context.md"), "utf8");
    expect(context).toContain("Tracks the demo.");
  });

  test("reports an existing project without failing", async () => {
    const { projects } = await setup();
    await projects.init({ name: "demo" });
    const again = await projects.init({ name: "DEMO" });
    expect(again).toEqual({ project: "demo", path: "projects/demo", exists: true, created: false });
  });

  test("reports whether a project exists", async () => {
    const { projects } = await setup();
    expect(await projects.status({ name: "demo" })).toEqual({
      project: "demo",
      path: "projects/demo",
      exists: false,
      kind: null,
    });
    await projects.init({ name: "demo" });
    expect(await projects.status({ name: "demo" })).toEqual({
      project: "demo",
      path: "projects/demo",
      exists: true,
      kind: "directory",
    });
  });

  test("refuses a file that blocks the project path", async () => {
    const { root, projects } = await setup();
    await mkdir(join(root, "projects"), { recursive: true });
    await writeFile(join(root, "projects", "demo"), "not a folder");
    await expect(projects.init({ name: "demo" })).rejects.toThrow("A file already blocks");
    await expect(projects.status({ name: "demo" })).resolves.toMatchObject({ exists: false, kind: "file" });
  });

  test.each(["", "   ", "héllo", "a/b", "../x", "..", "a.b", "a!b"])("rejects the name %p", async (name) => {
    const { projects } = await setup();
    await expect(projects.init({ name })).rejects.toThrow();
  });

  test("rejects a multi-line title", async () => {
    const { projects } = await setup();
    await expect(projects.init({ name: "demo", title: "a\nb" })).rejects.toThrow("single line");
  });

  test("does not modify the bank entry file", async () => {
    const { root, projects } = await setup();
    await writeFile(join(root, "AGENTS.md"), "# Bank\n");
    await projects.init({ name: "demo" });
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe("# Bank\n");
  });

  test("exposes the normalisation rules", () => {
    expect(normalizeProjectName("  toTo  ")).toBe("toto");
    expect(normalizeProjectName("my project_name")).toBe("my-project-name");
    expect(normalizeProjectName("my--project")).toBe("my-project");
  });
});
