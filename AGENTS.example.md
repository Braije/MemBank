# AGENTS — MemBank

Read before any change:

1. `src/rules.md` — normative service contract (invariants, tools, errors, evolution).
2. `README.md` — usage, configuration and commands.

Repository layout:

- `src/` — implementation.
- `tests/` — `bun:test` suites.
- `memory/` — memory bank content served by the MCP, when present in this checkout.

`AGENTS.example.md` is the template for this repository; the bank entry is `memory/AGENTS.md`, not this file. See `README.md#how-to-start`.

A behaviour change updates the contract and the tests together.
