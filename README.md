# MemBank

Local MCP server exposing a shared memory bank to several LLM sessions over HTTP.
Bun only, no third-party dependency, no authentication, localhost only.

The normative service contract is [`src/rules.md`](src/rules.md).

## How to start

Two different files, do not confuse them:

| File | Role |
|---|---|
| `AGENTS.example.md` (repo root) | Template for an agent working on the MemBank repository; copy it to `AGENTS.md` if needed. |
| `memory/AGENTS.md` | Entry point of the memory bank served by the MCP; versioned with this repository. |

1. Copy `.env.example` to `.env`.
2. Update the variables:
   - `MEMBANK_HOST=127.0.0.1` (keep localhost; `0.0.0.0` is only for a container)
   - `MEMBANK_PORT=7788`
   - `MEMBANK_ROOT=memory` (or the directory of your private bank)
   - `MEMBANK_TESTS=1` (`0` disables the pre-push tests)
3. Copy `AGENTS.example.md` to `AGENTS.md` only if the agent must read the repository instructions; `AGENTS.md` is ignored by Git and is not the bank entry.
4. Adapt `memory/AGENTS.md` (the committed bank entry), or point `MEMBANK_ROOT` to your private bank. Do not confuse it with the root `AGENTS.md`.
5. Install the pre-push hook: `bun run hooks:install`.
6. Start the server: `bun start`, then check `http://127.0.0.1:7788/health`; or use `docker compose up -d --build`.
7. Register `http://127.0.0.1:7788/mcp` in your MCP client.
8. Bind a project before using project memory: `membank: the current project is "xxx"` (or `memory_project_use`).

## Requirements

- Bun `>= 1.4.5` (pinned in `package.json`).
- No `bun install` step: the project has no dependency.

## Bank layout

Every path is relative to `memory/`, the bank root:

```text
memory/
├── AGENTS.md          shared session rules
├── common/
│   └── tools/         tooling shared by several projects (ADR review)
├── temp/              scratch and exchange area
└── projects/
    ├── bewikiz/
    ├── maplibreeasy/
    ├── webtools/
    └── membank/
```

Absolute paths, `..`, drive letters, reserved Windows names, mount names and
link escapes are rejected by the server.

## Configuration

`.env` at the project root (ignored by Git, loaded natively by Bun):

```text
MEMBANK_HOST=127.0.0.1
MEMBANK_PORT=7788
MEMBANK_ROOT=memory
```

| Variable | Default | Role |
|---|---|---|
| `MEMBANK_HOST` | `127.0.0.1` | Bind address; `0.0.0.0` inside a container, published to loopback only |
| `MEMBANK_PORT` | `7788` | HTTP port |
| `MEMBANK_ROOT` | `memory` | Bank root, resolved from the working directory |

`MEMBANK_ROOT` is also used by Docker Compose as the host path mounted at `/data`; it must be relative to the compose file. Inside the container it is overridden to `/data`.

## Start the server

```bash
bun start
```

- MCP endpoint: `http://127.0.0.1:7788/mcp`
- Health check: `http://127.0.0.1:7788/health`
- Development (watch mode): `bun dev`
- Unit tests: `bun test`

The server logs one startup line and stops on `Ctrl+C`.

## Docker

The container listens on `0.0.0.0`; publish it to host loopback only.

```bash
docker compose up --build
```

- MCP endpoint: `http://127.0.0.1:7788/mcp`
- Health check: `http://127.0.0.1:7788/health`
- `docker-compose.yml` mounts `./${MEMBANK_ROOT}` from `.env` at `/data`, and sets `MEMBANK_ROOT=/data` inside the container.
- Keep the same host and container port (`7788:7788`): the `Host` check expects `127.0.0.1:7788`.
- Never publish `0.0.0.0:7788`: the service has no authentication.

## Local Git hooks

`scripts/ci-run.sh` is shared by `.git/hooks/pre-push`, `post-merge` and `post-rewrite`:

- runs `bun run test` unless `MEMBANK_TESTS=0` is set in `.env`;
- then runs `docker compose up -d --build --force-recreate` when the Docker CLI and daemon are available;
- Docker failures are written to `.git/membank-ci.log` and ignored.

`--force-recreate` restarts the container even when the image is unchanged, for example after a docs-only push.

- `pre-push`: a failing test aborts the push.
- `post-merge` / `post-rewrite`: after `git pull` (merge, fast-forward or rebase), tests gate the Docker refresh.
- `.git/hooks/` is local and not versioned; the versioned template is `scripts/hook` and the shared logic is `scripts/ci-run.sh`.

Install or refresh the hooks after a clone:

```bash
bun run hooks:install
```

## Register the server

Most MCP clients accept a URL-based entry:

```json
{
  "mcpServers": {
    "membank": {
      "url": "http://127.0.0.1:7788/mcp"
    }
  }
}
```

The exact key depends on the client (Zed, Claude, Cursor, VS Code); the URL does not change.

## Tools

| Tool | Arguments | Description |
|---|---|---|
| `memory_list` | `path?`, `depth?` (1–10) | List folders and files; defaults to the bank root, one level deep |
| `memory_read` | `path`, `offset?`, `limit?` | Read a UTF-8 file, optionally a 1-based line range |
| `memory_search` | `query`, `path?`, `limit?` (1–100) | Case-insensitive literal search under `path`; returns matching lines with path, 1-based line number and a 200-character excerpt; default limit 20; skips binary files, symlinks and files over 1 MiB |
| `memory_create` | `path`, `content`, `overwrite?` | Create a file and its parent folders; refuses to replace unless `overwrite: true` |
| `memory_update` | `path`, `append?` **or** `oldText` + `newText`, `replaceAll?` | Append text, or replace an exact fragment; an ambiguous fragment requires `replaceAll: true` |
| `memory_delete` | `path`, `recursive?` | Delete a file or folder; a non-empty folder requires `recursive: true` |
| `memory_project_init` | `name`, `title?`, `description?` | Initialise `projects/<name>/` with `AGENTS.md` and `ai-context.md`; name normalised to lowercase; an existing project returns `created: false` |
| `memory_project_status` | `name?` | Report the session's current project, or check whether a name exists |
| `memory_project_use` | `name` | Bind an existing project to the current MCP session |

### Rules

- Paths are bank-relative: `projects/bewikiz/AGENTS.md`, `common/tools/...`, `temp/...`.
- `memory_read` returns the raw file content; the other tools return a JSON summary.
- `memory_search` is a linear scan (no index); it never follows a symlink and reports `truncated: true` when more matches exist beyond `limit`.
- Writes are atomic (temporary file plus rename); the last writer wins, with no locking or versioning.
- `memory_delete` never accepts the bank root.
- `memory_project_init` normalises `name` to lowercase (spaces and underscores become hyphens; accents and other characters are refused), creates `projects/<name>/AGENTS.md` and `ai-context.md`, or returns `created: false` when the project already exists. It never edits `memory/AGENTS.md`.

### Examples

Initialize:

```bash
curl -s http://127.0.0.1:7788/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
```

List the tools:

```bash
curl -s http://127.0.0.1:7788/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```

Initialise a project (the name is normalised to lowercase):

```bash
curl -s http://127.0.0.1:7788/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"memory_project_init","arguments":{"name":"toTo","title":"Toto","description":"Demo project."}}}'
```

Full CRUD cycle:

```bash
# Create
curl -s http://127.0.0.1:7788/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"memory_create","arguments":{"path":"temp/notes.md","content":"# Notes\n"}}}'

# Read
curl -s http://127.0.0.1:7788/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"memory_read","arguments":{"path":"temp/notes.md"}}}'

# Update (replace)
curl -s http://127.0.0.1:7788/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"memory_update","arguments":{"path":"temp/notes.md","oldText":"Notes","newText":"Demo"}}}'

# Update (append)
curl -s http://127.0.0.1:7788/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"memory_update","arguments":{"path":"temp/notes.md","append":"tail\n"}}}'

# List
curl -s http://127.0.0.1:7788/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"memory_list","arguments":{"path":"temp","depth":2}}}'

# Search
curl -s http://127.0.0.1:7788/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"memory_search","arguments":{"query":"demo","path":"temp"}}}'

# Delete
curl -s http://127.0.0.1:7788/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"memory_delete","arguments":{"path":"temp/notes.md"}}}'
```

A tool failure is returned as a normal JSON-RPC result with `isError: true` and
a readable message, so the LLM can correct its call.

## Project lifecycle

A project must be bound to the MCP session before project memory is used. The agent maps the user's phrasing to:

| User intent | Tool |
|---|---|
| "membank: initialise the project X" / "membank: create X" | `memory_project_init` |
| "membank: does X exist?" | `memory_project_status` with `name` |
| "membank: the current project is X" | `memory_project_use` |
| "membank: what is the current project?" | `memory_project_status` without `name` |

The intent may be phrased in any language, for example:

- `Membank: initialise le projet "toto"`
- `membank: crée "toto"`
- `membank: est-ce que "toto" existe ?`
- `membank: le projet courant est "toto"`

Once a project is bound:

- "update your memory" updates `projects/<current>/ai-context.md`, the canonical state file. `AGENTS.md` holds rules and pointers; `INDEX.md` is optional and used only when `AGENTS.md` references it. Entries are short and dated (`YYYY-MM-DD`) under the stable headings `Current focus`, `Decisions` and `Open points`.
- "what are the rules?" reads the bank `AGENTS.md`, then the current project's `AGENTS.md`, and follows the files it references; it never assumes `INDEX.md` exists.

`memory_project_init` creates the project or reports `created: false`; it does not bind the session by itself. When the user wants to work in the new project, the agent calls `memory_project_use` next.

Bindings live in memory and are lost when the server restarts or the session ends. To clear a binding, open a new session or send `DELETE /mcp` (there is no unbind tool); after reconnecting, check `memory_project_status` and re-bind with `memory_project_use` if needed.

Without a binding, the agent lists `projects/` and asks; it never guesses.

```bash
# Bind an existing project (use the Mcp-Session-Id returned by initialize)
curl -s http://127.0.0.1:7788/mcp \
  -H 'Content-Type: application/json' \
  -H 'Mcp-Session-Id: <session-id>' \
  -d '{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"memory_project_use","arguments":{"name":"toto"}}}'
```

## Protocol

- JSON-RPC 2.0 over `POST /mcp`; responses are `application/json`, no SSE.
- Methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`.
- Accepted protocol versions: `2025-06-18`, `2025-03-26`, `2024-11-05`.
- `Mcp-Session-Id` is issued on `initialize`; bank-level tools work without it.
  `memory_project_use` requires it, so each client keeps its own current project.
- `DELETE /mcp` drops the session and its current project.
- Notifications return `202` with no body.
- Standard JSON-RPC errors: `-32700` parse, `-32600` invalid request,
  `-32601` unknown method, `-32602` invalid params.

## Security

- Binds `127.0.0.1` only.
- No authentication by design.
- `Host` and `Origin` are checked against localhost to block DNS-rebinding
  attempts from a browser page.
