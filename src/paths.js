import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, win32 } from "node:path";

const RESERVED_WINDOWS_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export class PathError extends Error {
  constructor(message) {
    super(message);
    this.name = "PathError";
  }
}

function normalize(input, allowRoot) {
  if (typeof input !== "string") throw new PathError("path must be a string.");
  if (input.includes("\0")) throw new PathError("path must not contain a null byte.");
  if (input === "" || input === "." || input === "./" || input === ".\\") {
    if (!allowRoot) throw new PathError("path must not be empty.");
    return [];
  }
  if (isAbsolute(input) || win32.isAbsolute(input)) {
    throw new PathError(`path must be relative to the bank root: "${input}".`);
  }

  const segments = [];
  for (const segment of input.split(/[\\/]+/)) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") throw new PathError(`path must stay inside the bank root: "${input}".`);
    if (segment.includes(":")) throw new PathError(`path must not contain ":": "${input}".`);
    if (/[. ]$/.test(segment)) throw new PathError(`path must not end with a dot or a space: "${segment}".`);
    if (RESERVED_WINDOWS_NAME.test(segment)) {
      throw new PathError(`path uses a reserved Windows name: "${segment}".`);
    }
    segments.push(segment);
  }

  if (segments.length === 0 && !allowRoot) throw new PathError("path must not be empty.");
  return segments;
}

export async function createPathGuard(root) {
  const base = await realpath(resolve(root));

  async function existingAncestor(target, input) {
    let current = target;
    const tail = [];
    for (;;) {
      try {
        const real = await realpath(current);
        const rel = relative(base, real);
        if (rel !== "" && (rel.startsWith("..") || isAbsolute(rel))) {
          throw new PathError(`path escapes the bank root: "${input}".`);
        }
        return resolve(real, ...tail.reverse());
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const parent = dirname(current);
        if (parent === current) throw new PathError(`path escapes the bank root: "${input}".`);
        tail.push(basename(current));
        current = parent;
      }
    }
  }

  async function resolvePath(input, { allowRoot = false } = {}) {
    const segments = normalize(input, allowRoot);
    const absolute = resolve(base, ...segments);
    const safe = await existingAncestor(absolute, input);
    return { absolute: safe, path: segments.join("/") };
  }

  return { root: base, resolve: resolvePath };
}
