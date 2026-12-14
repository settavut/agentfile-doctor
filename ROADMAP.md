# Roadmap

[v0.5.0](https://github.com/settavut/agentfile-doctor/releases/tag/v0.5.0)
is the first public beta. Run `npx agentfile-doctor .` with Node.js 22+ or
use `settavut/agentfile-doctor@v0.5.0` in GitHub Actions.
Follow [issue #8](https://github.com/settavut/agentfile-doctor/issues/8)
for current work. Versions indicate the intended order and may change.

## Shipped

Versions through v0.4.0 were local previews.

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

- Extend the [public benchmark](benchmark/README.md) with regression cases
  for confirmed gaps in reference detection.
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
