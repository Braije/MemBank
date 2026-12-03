import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

const MAX_DEPTH = 10;
const RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

function requireText(value, label) {
  if (typeof value !== "string") throw new Error(`${label} must be a string.`);
  return value;
}

function requireInteger(value, label, { min, max }) {
  if (!Number.isInteger(value) || value < min || (max !== undefined && value > max)) {
    throw new Error(`${label} must be an integer${max === undefined ? ` >= ${min}` : ` between ${min} and ${max}`}.`);
  }
  return value;
}

function countOccurrences(text, fragment) {
  return text.split(fragment).length - 1;
}

async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (attempt >= 2 || !RETRY_CODES.has(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

async function writeAtomic(absolute, content) {
  const temporary = join(dirname(absolute), `.membank-tmp-${randomUUID()}`);
  try {
    await writeFile(temporary, content, "utf8");
    await renameWithRetry(temporary, absolute);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

function describeType(stats) {
  if (stats.isDirectory()) return "directory";
  if (stats.isFile()) return "file";
  if (stats.isSymbolicLink()) return "symlink";
  return "other";
}

export function createStore(guard) {
  async function list(input, depth = 1) {
    const target = await guard.resolve(input ?? "", { allowRoot: true });
    requireInteger(depth, "depth", { min: 1, max: MAX_DEPTH });

    const entries = [];
    async function walk(absolute, display, remaining) {
      const children = await readdir(absolute, { withFileTypes: true });
      children.sort((left, right) => left.name.localeCompare(right.name));
      for (const child of children) {
        const childAbsolute = join(absolute, child.name);
        const childDisplay = display ? `${display}/${child.name}` : child.name;
        const stats = await lstat(childAbsolute);
        entries.push({
          path: childDisplay,
          type: describeType(stats),
          size: stats.size,
          modified: stats.mtime.toISOString(),
        });
        if (stats.isDirectory() && remaining > 1) {
          await walk(childAbsolute, childDisplay, remaining - 1);
        }
      }
    }

    await walk(target.absolute, target.path, depth);
    return { path: target.path || ".", entries };
  }

  async function read(input, { offset, limit } = {}) {
    const target = await guard.resolve(input);
    const stats = await lstat(target.absolute);
    if (stats.isDirectory()) throw new Error(`"${target.path}" is a directory, not a file.`);
    const text = await readFile(target.absolute, "utf8");
    const totalLines = text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

    if (offset === undefined && limit === undefined) {
      return { path: target.path, content: text, totalLines };
    }

    const start = offset === undefined ? 0 : requireInteger(offset, "offset", { min: 1 }) - 1;
    const count = limit === undefined ? undefined : requireInteger(limit, "limit", { min: 1 });
    const lines = text.split("\n");
    const selected = lines.slice(start, count === undefined ? undefined : start + count);
    return {
      path: target.path,
      content: selected.join("\n"),
      totalLines,
      offset: start + 1,
      returnedLines: selected.length,
    };
  }

  async function create(input, content, { overwrite = false } = {}) {
    const target = await guard.resolve(input);
    requireText(content, "content");
    if (typeof overwrite !== "boolean") throw new Error("overwrite must be a boolean.");
    await mkdir(dirname(target.absolute), { recursive: true });

    if (overwrite) {
      await writeAtomic(target.absolute, content);
    } else {
      try {
        await writeFile(target.absolute, content, { encoding: "utf8", flag: "wx" });
      } catch (error) {
        if (error.code === "EEXIST") throw new Error(`File already exists: "${target.path}". Pass overwrite: true to replace it.`);
        throw error;
      }
    }
    return { path: target.path, bytes: Buffer.byteLength(content, "utf8"), created: true };
  }

  async function update(input, { append, oldText, newText, replaceAll = false } = {}) {
    const target = await guard.resolve(input);
    if (typeof replaceAll !== "boolean") throw new Error("replaceAll must be a boolean.");

    let text;
    try {
      text = await readFile(target.absolute, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") throw new Error(`File not found: "${target.path}".`);
      throw error;
    }

    if (append !== undefined) {
      requireText(append, "append");
      if (oldText !== undefined || newText !== undefined) {
        throw new Error("update accepts either append or oldText/newText, not both.");
      }
      const next = text + append;
      await writeAtomic(target.absolute, next);
      return { path: target.path, bytes: Buffer.byteLength(next, "utf8"), appended: Buffer.byteLength(append, "utf8") };
    }

    if (oldText === undefined || newText === undefined) {
      throw new Error("update requires append, or both oldText and newText.");
    }
    requireText(oldText, "oldText");
    requireText(newText, "newText");
    if (oldText === "") throw new Error("oldText must not be empty.");

    const matches = countOccurrences(text, oldText);
    if (matches === 0) throw new Error(`oldText not found in "${target.path}".`);
    if (matches > 1 && !replaceAll) {
      throw new Error(`oldText matches ${matches} times in "${target.path}". Pass replaceAll: true or use a longer unique fragment.`);
    }

    const next = replaceAll ? text.split(oldText).join(newText) : text.replace(oldText, newText);
    await writeAtomic(target.absolute, next);
    return {
      path: target.path,
      bytes: Buffer.byteLength(next, "utf8"),
      replaced: replaceAll ? matches : 1,
    };
  }

  async function remove(input, { recursive = false } = {}) {
    const target = await guard.resolve(input);
    if (typeof recursive !== "boolean") throw new Error("recursive must be a boolean.");
    const stats = await lstat(target.absolute);
    if (stats.isDirectory()) {
      if (recursive) await rm(target.absolute, { recursive: true });
      else await rmdir(target.absolute);
    } else {
      await rm(target.absolute);
    }
    return { path: target.path, type: describeType(stats), deleted: true };
  }

  return { list, read, create, update, remove };
}
