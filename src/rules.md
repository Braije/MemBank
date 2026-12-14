# MemBank — service rules

Normative contract of the local MCP service. `src/*.js` implements it and `tests/*.test.js` verifies it. A rule without a test is an intention, not a contract.

This file is **not** the working memory of the project: architecture notes, context and decisions live in `memory/projects/membank/`. Instructions for the bank clients live in `memory/AGENTS.md` and the project folders.

## 1. Scope

- Local MCP server exposing the memory bank at `MEMBANK_ROOT`.
- HTTP only, JSON-RPC 2.0, no SSE.
- No authentication, no TLS, no CORS, no multi-tenant.
- Bun `>= 1.4.5`; no third-party dependency; implementation under `src/`, tests under `tests/`.
- Binds `127.0.0.1` by default; `MEMBANK_HOST` may set `0.0.0.0` inside a container, published to host loopback only.

## 2. Configuration

| Variable | Default | Rule |
|---|---|---|
| `MEMBANK_HOST` | `127.0.0.1` | bind address; `0.0.0.0` only for a container, never published beyond loopback |
| `MEMBANK_PORT` | `7788` | integer from 1 to 65535; an invalid value aborts startup |
| `MEMBANK_ROOT` | `memory` | resolved from the working directory; must exist and be a directory at startup |

- `.env` is loaded by Bun; the service owns no secret.
- Request bodies are limited to 16 MiB.

## 3. Network and transport

- `POST /mcp` is the only JSON-RPC endpoint; responses are `application/json`; SSE is not supported.
- `GET /health` returns `{ ok, name, version, root }`.
- `GET /mcp` returns 405; `DELETE /mcp` removes the session and returns 204; other paths return 404.
- `Host`, when present, must be `127.0.0.1:<port>`, `localhost:<port>` or `[::1]:<port>`.
  `Origin`, when present, must be the matching localhost origin. Otherwise the request gets 403.
- Binding `0.0.0.0` does not relax the `Host`/`Origin` allowlist.
- A notification (request without `id`) returns 202 with an empty body.
- `Mcp-Session-Id` is generated on `initialize` and returned. Bank-level tools work without it; `memory_project_use` requires an active session. Sessions are in-memory and lost on restart.
- Supported protocol versions: `2025-06-18`, `2025-03-26`, `2024-11-05`.
  An unknown requested version falls back to the newest supported one.

## 4. Protocol

- JSON-RPC 2.0 objects only; a batch array is rejected with `-32600`.
- Methods: `initialize`, `notifications/*`, `ping`, `tools/list`, `tools/call`.
- Error codes: `-32700` parse, `-32600` invalid request, `-32601` unknown method, `-32602` invalid params, `-32603` internal.
- A parse or invalid-request error uses HTTP 400; a method or tool error uses HTTP 200.
- A tool failure is a normal result with `isError: true` and a readable message; it is not a JSON-RPC error.
- An unknown tool is `-32602`.
- Error messages use bank-relative paths and never expose a stack trace or an absolute path.

## 5. Path confinement

- Every path argument is relative to the bank root, for example `projects/membank/AGENTS.md`.
- Rejected: a non-string, a null byte, an empty path (except the list root), a POSIX or Windows absolute path, a drive-qualified or UNC path, a `..` segment, a `:` anywhere, a segment ending with a dot or a space, a reserved Windows name, and any escape through a link or a junction.
- The real path of the nearest existing ancestor must stay inside the bank root.
- The bank root is accepted only by `memory_list`; `memory_delete` never accepts it.
- Returned paths use `/` as separator.

## 6. Tools

| Tool | Arguments | Contract |
|---|---|---|
| `memory_list` | `path?`, `depth?` (1–10) | List folders and files with type, size and modification date; the root is allowed; a symlink is reported but not followed |
| `memory_read` | `path`, `offset?`, `limit?` | Return the raw UTF-8 content; `offset` and `limit` are 1-based lines; a directory is an error |
| `memory_search` | `query`, `path?`, `limit?` (1–100) | Case-insensitive literal search line by line under `path` (default: bank root); returns `{ path, query, matches, truncated }` with `matches` entries `{ path, line, text }` (`line` 1-based, `text` trimmed and capped at 200 characters); default limit 20; skips binary files (NUL byte), symlinks and files over 1 MiB; never follows a symlink |
| `memory_create` | `path`, `content`, `overwrite?` | Create parents; exclusive create unless `overwrite: true`; an overwrite is atomic |
| `memory_update` | `path`, `append?` **or** `oldText`+`newText`, `replaceAll?` | Append verbatim, or replace an exact fragment; several matches require `replaceAll: true`; the write is atomic |
| `memory_delete` | `path`, `recursive?` | Delete a file or an empty folder; a non-empty folder requires `recursive: true`; the root is refused |
| `memory_project_init` | `name`, `title?`, `description?` | Create a skeleton, or report an existing project with `created: false`; see section 8 |
| `memory_project_status` | `name?` | Without a name, report the session's current project; with a name, report existence and kind; read-only |
| `memory_project_use` | `name` | Bind an existing project to the session; a missing project is a tool error |

- `memory_read` returns the file content as text; every other tool returns a JSON summary.
- Argument validation failures are tool errors (`isError: true`).

## 7. Project lifecycle and session binding

- A session is created on `initialize` and keyed by `Mcp-Session-Id`; it starts without a project.
- `memory_project_status` without a name returns `{ current, path }`, with `current: null` when unbound. With a name it returns `{ project, path, exists, kind }`, where `kind` is `directory`, `file` or `null`. It never mutates state.
- `memory_project_use` requires an active session and an existing directory; it binds the slug to the session. A missing project is a tool error that suggests `memory_project_init`; a file at the path is a tool error.
- `memory_project_init` does not bind by itself. After creation, the agent calls `memory_project_use` when the user wants to work in the new project.
- The binding is per session, not global: concurrent clients keep separate current projects. Restarting the server loses the bindings.
- Paths stay bank-relative. The binding guides the agent; it does not rewrite paths and does not sandbox writes to the current project.
- Without a binding, an intent such as "update your memory" is ambiguous: the agent lists `projects/` and asks the user.
- To clear a binding, the client opens a new session or deletes the current one with `DELETE /mcp`; there is no unbind tool.
- Bindings live in memory and are lost on restart; after reconnecting, the agent checks `memory_project_status` and re-binds with `memory_project_use` when needed.

## 8. Project initialisation

- `name` is normalised: trim, lowercase, each run of whitespace or `_` becomes `-`, repeated `-` collapse, leading and trailing `-` are removed.
- The result must match `^[a-z0-9][a-z0-9-]*$` and be at most 64 characters.
- Accents and other characters are refused with a clear message; there is no transliteration.
- `title` and `description` are optional single-line strings; a newline is refused.
- `title` defaults to the normalised name; the templates use generic defaults when `description` is absent.
- An existing directory is reported with `created: false`; a file at the path is an error.
- The folder is claimed with an exclusive `mkdir`; `AGENTS.md` and `ai-context.md` are then written. A failure removes the folder created by this call.
- The bank root `memory/AGENTS.md` is never edited automatically.
- A creation returns `{ project, title, path, exists: true, created: true, files }`; an existing directory returns `{ project, path, exists: true, created: false }`.
- `AGENTS.md` designates `ai-context.md` as the canonical state file and states that `INDEX.md` is optional and used only when referenced.
- `ai-context.md` ships stable headings `Current focus`, `Decisions` and `Open points`, filled with short dated entries (`YYYY-MM-DD`).

## 9. Writes

- Content is UTF-8; binary files are not supported.
- An atomic write uses a same-directory temporary file named `.membank-tmp-<uuid>`, then a rename, with a short retry on `EPERM`, `EBUSY` or `EACCES`.
- The last writer wins; there is no locking and no versioning.
- A write is never routed outside the bank root.

## 10. Evolution

- A new tool requires: its schema in this file, its handler, its tests, and a README update.
- Existing tool names and argument names stay backward compatible. A breaking change requires an explicit user decision.
- A new invariant requires a test and a section in this file.
- The contract, the implementation, the tests and the README change together.
- No opportunistic change outside an explicit `GO`.

## 11. Non-goals

- Authentication, TLS, CORS, multi-tenant isolation.
- SSE, WebSocket, file watching, persistent search index (`memory_search` is a linear scan).
- Locking, versioning, merging, conflict resolution.
- Binary file editing.
- Rewriting or sandboxing paths around the current project: the binding is guidance, not a filter.
- A user interface.

## 12. Verification

- `bun test` is the only required check.
- The suite covers: path confinement (including a junction escape), store create/read/update/delete semantics, search (case-insensitive match, scope, line numbers, limit/truncated, binary skip, confinement), project initialisation, templates, status and name normalisation, session binding and isolation, MCP initialisation, tool listing and calls, notifications, health, error codes, Host/Origin filtering, host configuration and protocol-version fallback.
- Every new invariant must land with its test.
