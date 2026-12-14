import { RpcError, INVALID_PARAMS } from "./rpc.js";

export const TOOLS = [
  {
    name: "memory_list",
    description:
      "List folders and files under a bank-relative path. Paths are relative to the memory bank root; never absolute.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: 'Bank-relative folder path. Defaults to the bank root.' },
        depth: {
          type: "integer",
          minimum: 1,
          maximum: 10,
          default: 1,
          description: "How many directory levels to list.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "memory_read",
    description:
      "Read a UTF-8 text file from the memory bank. Use offset and limit to read a line range of a large file.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Bank-relative file path." },
        offset: { type: "integer", minimum: 1, description: "First line to return (1-based)." },
        limit: { type: "integer", minimum: 1, description: "Maximum number of lines to return." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "memory_search",
    description:
      "Search UTF-8 text files in the memory bank for a case-insensitive literal string. Returns matching path, 1-based line number and a 200-character excerpt; binary files, symlinks and files larger than 1 MiB are skipped.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Literal text to find (case-insensitive)." },
        path: { type: "string", description: "Bank-relative file or folder to search. Defaults to the bank root." },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 20,
          description: "Maximum number of matching lines.",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "memory_create",
    description:
      "Create a text file in the memory bank, creating parent folders as needed. Fails if the file exists unless overwrite is true.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Bank-relative file path." },
        content: { type: "string", description: "Full UTF-8 content." },
        overwrite: { type: "boolean", default: false, description: "Replace an existing file." },
      },
      required: ["path", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "memory_update",
    description:
      "Update a text file in the memory bank, either by replacing an exact fragment or by appending text. Writes are atomic; the last writer wins.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Bank-relative file path." },
        append: { type: "string", description: "Text appended verbatim at the end of the file." },
        oldText: { type: "string", description: "Exact fragment to replace." },
        newText: { type: "string", description: "Replacement for oldText." },
        replaceAll: { type: "boolean", default: false, description: "Replace every occurrence of oldText." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "memory_delete",
    description:
      "Delete a file or folder from the memory bank. A non-empty folder requires recursive: true.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Bank-relative path." },
        recursive: { type: "boolean", default: false, description: "Delete a folder and all its content." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "memory_project_init",
    description:
      "Initialise a project folder under projects/. The name is normalised to lowercase; AGENTS.md and ai-context.md are created, or created: false is returned when the project already exists.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: 'Project name, normalised to lowercase (for example "toTo" becomes "toto").',
        },
        title: { type: "string", description: "Human-readable title. Defaults to the normalised name." },
        description: { type: "string", description: "One-line project description." },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "memory_project_status",
    description:
      "Report the current project of the session, or check whether a project exists. Without a name, returns { current, path }; current is null when no project is bound.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Project name to check; normalised to lowercase." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "memory_project_use",
    description:
      "Bind an existing project to the current MCP session. After binding, project memory is addressed as projects/<name>/.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Existing project name; normalised to lowercase." },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
];

function requireString(args, key, { allowEmpty = false } = {}) {
  const value = args[key];
  if (typeof value !== "string" || (!allowEmpty && value.length === 0)) {
    throw new Error(`${key} must be a non-empty string.`);
  }
  return value;
}

function optionalString(args, key) {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error(`${key} must be a string.`);
  return value;
}

function optionalBoolean(args, key) {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`${key} must be a boolean.`);
  return value;
}

function optionalInteger(args, key, { min, max }) {
  const value = args[key];
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < min || (max !== undefined && value > max)) {
    throw new Error(`${key} must be an integer${max === undefined ? ` >= ${min}` : ` between ${min} and ${max}`}.`);
  }
  return value;
}

function jsonResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function textResult(value) {
  return { content: [{ type: "text", text: value }] };
}

export async function callTool(name, args, { store, projects, sessions, sessionId }) {
  if (args !== undefined && args !== null && (typeof args !== "object" || Array.isArray(args))) {
    throw new RpcError(INVALID_PARAMS, "tools/call arguments must be an object.");
  }
  const input = args ?? {};

  try {
    switch (name) {
      case "memory_list": {
        const path = optionalString(input, "path") ?? "";
        const depth = optionalInteger(input, "depth", { min: 1, max: 10 }) ?? 1;
        return jsonResult(await store.list(path, depth));
      }
      case "memory_read": {
        const path = requireString(input, "path");
        const offset = optionalInteger(input, "offset", { min: 1 });
        const limit = optionalInteger(input, "limit", { min: 1 });
        return textResult((await store.read(path, { offset, limit })).content);
      }
      case "memory_search": {
        const query = requireString(input, "query");
        const path = optionalString(input, "path") ?? "";
        const limit = optionalInteger(input, "limit", { min: 1, max: 100 }) ?? 20;
        return jsonResult(await store.search(path, { query, limit }));
      }
      case "memory_create": {
        const path = requireString(input, "path");
        const content = requireString(input, "content", { allowEmpty: true });
        const overwrite = optionalBoolean(input, "overwrite") ?? false;
        return jsonResult(await store.create(path, content, { overwrite }));
      }
      case "memory_update": {
        const path = requireString(input, "path");
        const append = optionalString(input, "append");
        const oldText = optionalString(input, "oldText");
        const newText = optionalString(input, "newText");
        const replaceAll = optionalBoolean(input, "replaceAll") ?? false;
        return jsonResult(await store.update(path, { append, oldText, newText, replaceAll }));
      }
      case "memory_delete": {
        const path = requireString(input, "path");
        const recursive = optionalBoolean(input, "recursive") ?? false;
        return jsonResult(await store.remove(path, { recursive }));
      }
      case "memory_project_init": {
        const name = requireString(input, "name");
        const title = optionalString(input, "title");
        const description = optionalString(input, "description");
        return jsonResult(await projects.init({ name, title, description }));
      }
      case "memory_project_status": {
        const name = optionalString(input, "name");
        if (name === undefined || name.trim() === "") {
          const current = sessions.get(sessionId)?.project ?? null;
          return jsonResult({ current, path: current ? `projects/${current}` : null });
        }
        return jsonResult(await projects.status({ name }));
      }
      case "memory_project_use": {
        const name = requireString(input, "name");
        const session = sessions.get(sessionId);
        if (!session) throw new Error("No active MCP session. Reconnect the MCP client and retry.");
        const result = await projects.status({ name });
        if (!result.exists) {
          if (result.kind === "file") throw new Error(`A file blocks the project path: "${result.path}".`);
          throw new Error(`Project "${result.project}" does not exist. Create it with memory_project_init.`);
        }
        session.project = result.project;
        return jsonResult({ current: result.project, path: result.path, exists: true });
      }
      default:
        throw new RpcError(INVALID_PARAMS, `Unknown tool: "${name}".`);
    }
  } catch (error) {
    if (error instanceof RpcError) throw error;
    return { content: [{ type: "text", text: error.message }], isError: true };
  }
}
