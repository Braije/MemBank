# AGENTS — shared memory bank

This file is the entry point of the memory bank. Adapt the placeholders to your
setup. Keep personal paths and data out of this file; point `MEMBANK_ROOT` to a
private bank directory for them.

## Session entry

Read this file first, then the project rules:

1. `projects/<project>/AGENTS.md` — project rules and working context.
2. `projects/<project>/ai-context.md` — current working context.

All paths are relative to the bank root (`memory/`). Never use an absolute
path, a drive letter, a mount name or a resolved path.

## Bank layout

```text
memory/
├── AGENTS.md            session entry and shared rules
├── common/              cross-project notes and shared tools
├── temp/                scratch and exchange area
└── projects/
    └── <project>/       project memory: AGENTS.md, ai-context.md, ...
```

A new project is initialised with `memory_project_init`; the name is normalised
to lowercase and the tool creates `AGENTS.md` and `ai-context.md`.

## Project lifecycle

Bind a project to the session before using project memory.

| Intent | Tool |
|---|---|
| initialise or create project X | `memory_project_init` |
| does X exist? | `memory_project_status` with `name` |
| the current project is X | `memory_project_use` |
| what is the current project? | `memory_project_status` without `name` |

Once a project is bound:

- "update your memory" updates the canonical state files of
  `projects/<current>/`, identified in its `AGENTS.md` / `INDEX.md`;
- "what are the rules?" reads this file, then the current project's
  `AGENTS.md` / `INDEX.md`.

Without a binding, list `projects/` and ask; never guess.

## Project binding declaration

- A user statement of the form `MemBank: the current project is <name>` (or
  the equivalent in the user's language, such as
  `MemBank: le projet courant est <name>`; case-insensitive for `MemBank`)
  declares the current project and binds it for the session.
- Normalize `<name>` by trimming and lowercasing it, then match it against the
  existing folders under `projects/`. If no exact folder matches, compare
  compact forms (ignoring spaces, hyphens and underscores) and accept only a
  unique match.
- On a unique match, call `memory_project_use` with the matched folder name and
  confirm the bound project in the reply.
- On no match or an ambiguous match, do not bind arbitrarily: list `projects/`
  and ask the user to confirm.
- This declaration only binds the project; it starts no other work.

## Access rules

- Write only inside the current project folder; `common/` and `temp/` are shared.
- Never touch another project's folder without an explicit request.
- One physical copy, no versioning: a write is immediately visible, and the
  last writer wins.
- Never delete or move another project's content without an explicit request.
- Never commit credentials or personal paths.

## Work authorization

- A message ending with `?` is a question: answer it and stop.
- Do not start an implementation without an explicit `GO`.
- A `GO` covers only its stated scope.

## Reference

- Service contract: `src/rules.md`.
- Usage and commands: `README.md`.
