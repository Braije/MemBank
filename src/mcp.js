import pkg from "../package.json" with { type: "json" };
import { callTool, TOOLS } from "./tools.js";
import { INVALID_PARAMS, METHOD_NOT_FOUND, RpcError } from "./rpc.js";

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = [
  "Shared memory bank served over MCP. All paths are relative to the bank root; never use an absolute path or a mount name.",
  "",
  "Project lifecycle — a project must be bound before project memory is used:",
  "- `membank: initialise the project X` or `membank: create X` -> memory_project_init. It creates the skeleton, or reports created: false when the project already exists. If the user wants to work in the new project, call memory_project_use next.",
  "- `membank: does X exist?` -> memory_project_status with name.",
  "- `membank: the current project is X` -> memory_project_use. It binds the project to this MCP session.",
  "- `membank: what is the current project?` -> memory_project_status without a name.",
  "The user may phrase these in French: `membank: initialise le projet X`, `membank: crée X`, `membank: est-ce que X existe ?`, `membank: le projet courant est X`.",
  "Bindings live in memory and are lost when the server restarts or the session ends: after reconnecting, check memory_project_status and re-bind with memory_project_use.",
  "",
  "Once a project is bound:",
  "- `update your memory` (or the equivalent in any language) -> update projects/<current>/ai-context.md, the canonical state file. Record decisions, current focus and open points under its stable headings with short dated entries (YYYY-MM-DD). AGENTS.md holds rules and pointers; INDEX.md is optional and used only when AGENTS.md references it. Never write outside that project; temp/ is allowed for scratch.",
  "- `what are the rules?` -> read the bank AGENTS.md, then projects/<current>/AGENTS.md, and follow the files it references. Never assume INDEX.md exists; use it only when referenced.",
  "If no project is bound, call memory_project_status, list the bank root, and ask the user; never guess. To clear a binding, open a new session or delete the current one (DELETE /mcp); there is no unbind tool.",
  "",
  "Structure: projects/<project>/ (project memory), common/ (cross-project notes), temp/ (scratch).",
  "Use memory_search to find a note without knowing its path (case-insensitive text search; binary files and symlinks are skipped).",
  "Tools: memory_list, memory_read, memory_search, memory_create, memory_update, memory_delete, memory_project_init, memory_project_status, memory_project_use. Call tools/list for schemas.",
  "Writes are atomic and unversioned; the last writer wins.",
].join("\n");

function initialize(params) {
  const requested = typeof params?.protocolVersion === "string" ? params.protocolVersion : "";
  const protocolVersion = PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0];
  return {
    protocolVersion,
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: pkg.name, version: pkg.version },
    instructions: INSTRUCTIONS,
  };
}

export function createMcp({ store, projects, sessions }) {
  return {
    async handle(method, params = {}, sessionId) {
      switch (method) {
        case "initialize":
          return initialize(params);
        case "ping":
          return {};
        case "tools/list":
          return { tools: TOOLS };
        case "tools/call": {
          if (!params || typeof params !== "object") {
            throw new RpcError(INVALID_PARAMS, "tools/call requires an object params.");
          }
          if (typeof params.name !== "string") {
            throw new RpcError(INVALID_PARAMS, "tools/call requires a tool name.");
          }
          return callTool(params.name, params.arguments, { store, projects, sessions, sessionId });
        }
        default:
          throw new RpcError(METHOD_NOT_FOUND, `Method not found: "${method}".`);
      }
    },
  };
}
