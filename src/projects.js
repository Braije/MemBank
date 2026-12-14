import { lstat, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_NAME_LENGTH = 64;

export function normalizeProjectName(input) {
  if (typeof input !== "string") throw new Error("name must be a string.");
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug === "") throw new Error("name must not be empty.");
  if (slug.length > MAX_NAME_LENGTH) throw new Error(`name must be at most ${MAX_NAME_LENGTH} characters.`);
  if (!NAME_PATTERN.test(slug)) {
    throw new Error(
      `name must use lowercase letters, digits and hyphens after normalisation (got "${slug}"); ` +
        "accents and other characters are not transliterated.",
    );
  }
  return slug;
}

function optionalLine(value, label) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`${label} must be a string.`);
  const line = value.trim();
  if (line === "") return undefined;
  if (/[\r\n]/.test(line)) throw new Error(`${label} must be a single line.`);
  return line;
}

function agentsTemplate(slug, title, description) {
  const scope = description ?? `Project memory for ${title}.`;
  return `# AGENTS — ${title}

## Scope

${scope}

## Memory

- \`ai-context.md\` is the canonical state file of this project: keep current focus, decisions and open points there.
- Keep its section headings stable and add short dated entries, for example \`- YYYY-MM-DD: ...\`.
- \`INDEX.md\` is optional; create and use it only if this file references it.

## Rules

- Bank paths are relative to the memory bank root (\`memory/\`).
- Read this file, then \`ai-context.md\`, before any analysis or action.
- Write only under \`projects/${slug}/\`; use \`temp/\` for scratch files.
- Never use an absolute path, a mount name or a link that escapes the bank.
`;
}

function contextTemplate(title, description) {
  const role = description ?? `Working context for ${title}.`;
  return `# ${title} — working context

## Role

${role}

## Current focus

- (none yet)

## Decisions

- (none yet)

## Open points

- (none yet)
`;
}

export function createProjects({ guard }) {
  async function status({ name } = {}) {
    const slug = normalizeProjectName(name);
    const folder = `projects/${slug}`;
    const target = await guard.resolve(folder);
    let kind = null;
    try {
      const stats = await lstat(target.absolute);
      kind = stats.isDirectory() ? "directory" : "file";
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    return { project: slug, path: folder, exists: kind === "directory", kind };
  }

  async function init({ name, title, description } = {}) {
    const slug = normalizeProjectName(name);
    const cleanTitle = optionalLine(title, "title") ?? slug;
    const cleanDescription = optionalLine(description, "description");
    const folder = `projects/${slug}`;
    const current = await status({ name: slug });

    if (current.kind === "directory") {
      return { project: slug, path: folder, exists: true, created: false };
    }
    if (current.kind === "file") {
      throw new Error(`A file already blocks the project path: "${folder}".`);
    }

    const target = await guard.resolve(folder);
    await mkdir(resolve(guard.root, "projects"), { recursive: true });
    try {
      await mkdir(target.absolute);
    } catch (error) {
      if (error.code === "EEXIST") {
        const stats = await lstat(target.absolute);
        if (stats.isDirectory()) return { project: slug, path: folder, exists: true, created: false };
        throw new Error(`A file already blocks the project path: "${folder}".`);
      }
      throw error;
    }

    try {
      await writeFile(join(target.absolute, "AGENTS.md"), agentsTemplate(slug, cleanTitle, cleanDescription), "utf8");
      await writeFile(join(target.absolute, "ai-context.md"), contextTemplate(cleanTitle, cleanDescription), "utf8");
    } catch (error) {
      await rm(target.absolute, { recursive: true, force: true }).catch(() => {});
      throw error;
    }

    return {
      project: slug,
      title: cleanTitle,
      path: folder,
      exists: true,
      created: true,
      files: [`${folder}/AGENTS.md`, `${folder}/ai-context.md`],
    };
  }

  return { status, init };
}
