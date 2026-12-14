# Roadmap

Agent Doctor ships as local preview releases while the rule set and CLI
contract settle. This page lists what has shipped, what is next and what is
intentionally out of scope. Versions are sequencing hints, not dates.

## Shipped (local previews)

- **v0.1.0** — Core audit of instructions, package scripts, local references
  and MCP definitions. Scores, token estimates and diagnostics as text or
  JSON. Starter `AGENTS.md` with `--fix`.
- **v0.2.0** — Baseline comparisons with `--save-baseline` and `--baseline`.
  GitHub Actions annotations with `--github`. `npm run demo` reproduces a
  sample pull request.
- **v0.3.0** — Context inspector (`inspect`) and optimizer (`optimize`) for
  Codex, Claude, Gemini, Cursor and Copilot. Instruction `sync`. Static
  Laravel, PHP, Composer, Python, Go, Docker and Make command checks.
- **v0.4.0** — Workspace scans with an offline HTML report, deep reference
  tracing with `--deep`, project guide generation with `generate`, Cargo
  workspace checks and coverage-limited scoring.
- **v0.5.0** — Project configuration with `.agentdoctor.json`, `.gitignore`
  awareness, rule documentation with `explain`, health score badges with
  `badge` and the composite GitHub Action.

## Next

### `v0.6.0`

- First public npm and GitHub release: install with `npx agentfile-doctor`
  and use `settavut/agentfile-doctor` as a GitHub Action.
- Collect community feedback on false positives and missed findings through
  the bug and rule issue templates, and refine rules and agent profiles based
  on real repositories.
- Additional agent profiles for instruction files and scoped rules that are
  in active use.

### `v1.0.0`

- A stable JSON schema and CLI contract: documented rule names, exit codes,
  baseline format and output fields with a compatibility policy for later
  changes.
- Release notes and migration guidance for anything that changes behavior
  before `1.0`.

## Deferred or out of scope

- **IDE extensions.** The CLI, JSON output and annotations already integrate
  with editors and CI. Native extensions are not planned.
- **Cloud dashboards.** Reports stay on your machine. The HTML report is
  self-contained and needs no server or account.
- **LLM or API-key dependent checks.** The core stays fast, offline and
  deterministic. No scan sends project content to a model or service.

## Shaping the roadmap

Open a bug or rule proposal using the
[issue templates](https://github.com/settavut/agentfile-doctor/issues/new/choose).
Reproducible synthetic examples move fastest. See
[CONTRIBUTING.md](CONTRIBUTING.md) for development setup and
[CHANGELOG.md](CHANGELOG.md) for released changes.
