<p align="center">
  <img src="docs/agent-doctor.png" alt="Agent Doctor terminal stethoscope" width="104" height="104">
</p>
<h1 align="center">Agent Doctor</h1>
<p align="center"><strong>English</strong> · <a href="https://github.com/settavut/agentfile-doctor/blob/main/README.zh-CN.md">简体中文</a> · <a href="https://github.com/settavut/agentfile-doctor/blob/main/README.th.md">ภาษาไทย</a></p>
<p align="center"><strong>Catch stale instructions before a coding agent follows them.</strong></p>
<p align="center">
  <a href="https://www.npmjs.com/package/agentfile-doctor"><img src="https://img.shields.io/npm/v/agentfile-doctor" alt="npm version"></a>
  <a href="https://github.com/settavut/agentfile-doctor/actions/workflows/ci.yml"><img src="https://github.com/settavut/agentfile-doctor/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-16765c" alt="MIT license"></a>
</p>
<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#configure-with-agentdoctorjson">Config</a> ·
  <a href="#explain-any-rule">Explain</a> ·
  <a href="#health-score-badge">Badge</a> ·
  <a href="#scan-a-workspace">Workspace</a> ·
  <a href="#inspect-an-agents-project-context">Inspect</a> ·
  <a href="#sync-shared-instructions">Sync</a> ·
  <a href="#check-only-new-findings">Baseline</a> ·
  <a href="#github-actions">GitHub Actions</a> ·
  <a href="#cli">CLI</a> ·
  <a href="benchmark/README.md">Benchmark</a> ·
  <a href="https://github.com/settavut/agentfile-doctor/discussions">Discussions</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

Agent Doctor checks instructions for Codex, Claude Code, Cursor, Gemini and
Copilot. It flags missing scripts, broken links, conflicting instructions
and differences between MCP configurations. Scans run locally, are read-only
by default and need no API key.

## Quick start

From your project root with **Node.js 22+**, run

```sh
npx agentfile-doctor .
```

If you renamed a test script and left `npm run test:unit` in `AGENTS.md`,
the report points to the line that still uses the old name. Update the guide
and run the scan again.

![A sample project scores 65 before fixing a stale command and a missing guide, then 100 after both edits](docs/demo.gif)

```sh
npx agentfile-doctor explain missing-script
npx agentfile-doctor . --json
npx agentfile-doctor inspect --agent codex --target .
```

Use a [baseline](#check-only-new-findings) to fail CI only on new findings.
For repeatable builds, run `npm install --save-dev --save-exact agentfile-doctor`
and commit the lockfile.

To try the demo from a source checkout, run `npm ci` and `npm run demo`.
The demo builds the CLI and cleans up its temporary sample project.
Inside the Agent Doctor checkout, use `node dist/cli.js .` after building.

### What we found in 100 TypeScript projects

52 had a non-empty root `AGENTS.md` file. Across 36 guides with checkable
local references, all 516 occurrences resolved at the pinned commits.
[Read the study, limitations and reproduction steps](benchmark/README.md).

## Configure with `.agentdoctor.json`

Place an optional `.agentdoctor.json` file at your project root to customize
ignored paths, token budgets and per-rule severities:

```json
{
  "ignore": ["archive/**", "backups/**"],
  "respectGitignore": true,
  "maxTokens": 8000,
  "rules": {
    "missing-file": "error",
    "instruction-conflict": "warning",
    "context-budget": "off"
  }
}
```

- `ignore`: glob patterns relative to the project root to skip during discovery and `--deep` tracing.
- `respectGitignore`: honor `.gitignore` rules during discovery (default `true`).
- `maxTokens`: default per-file token budget when `--max-tokens` is not passed on the command line.
- `rules`: override any known rule ID to `"error"`, `"warning"` or `"off"`. Invalid config files report `invalid-config`.

## Explain any rule

List every rule or inspect why a finding triggers and how to fix it:

```sh
npx agentfile-doctor explain
npx agentfile-doctor explain missing-script
npx agentfile-doctor explain instruction-conflict --json
```

## Health score badge

Generate a local SVG badge, a Shields.io endpoint JSON file or a Markdown snippet from the current audit score:

```sh
npx agentfile-doctor badge . --output badge.svg
npx agentfile-doctor badge . --format json --output badge.json
npx agentfile-doctor badge . --format markdown
```

Use `--force` to update an existing badge file in CI, `--style flat-square` for square corners, or `--label "Agent Health"` to customize the left label.

## Scan a workspace

```sh
npx agentfile-doctor workspace ../apps ../web --deep --html report.html
npx agentfile-doctor workspace ../apps --json
```

Pass one or more project roots or parent directories. With no arguments,
discovery starts in the working directory. It descends four levels, skips
hidden folders, symlinks and common generated directories, and stops at the
first project marker on each path. Markers include Git metadata, standard
instruction filenames, common manifests, Makefiles, Dockerfiles and Python
scripts. A monorepo counts as one project. Explicitly pass a nested project
to inspect it separately. Identical roots are deduplicated.

`--html` creates a new, self-contained file with searchable project details,
status filters, sorting and separate charts for guides and referenced reading.
No server, CDN or API key is needed. The report includes project names,
relative paths and diagnostics. Review it before sharing. Existing files are
never replaced. You can combine this with `--json`. The CLI writes the report
even if findings cause exit code 1. `--strict` also fails on warnings.

## Trace additional reading

```sh
npx agentfile-doctor inspect --agent codex --target src --deep
npx agentfile-doctor . --deep --json
```

Add `--deep` to audit, workspace, inspect or optimize. Each report keeps
`estimatedTokens` separate from `references.additionalTokens`. The former is
the guide inventory or selected agent context. The latter estimates optional
reading reachable via relative Markdown links, simple inline paths, imports
and plain filenames such as `docs/guide.md`.

Each discovered document lists its first referring file and line. The
traversal counts a path once, skips symlinks and external paths, and never
runs commands from documents. It limits traversal to five hops, 100
additional files, 2,000 candidate paths, 1 MiB per file and 4 MiB in total.
A partial result has `references.limited` set to true. Unresolved prose
references do not create errors. This feature estimates reading volume
without linting additional documents or adding them to an agent's score.

## Generate a project guide

```sh
npx agentfile-doctor generate ../my-app
npx agentfile-doctor generate ../my-app --json
npx agentfile-doctor generate ../my-app --write
```

Preview the guide first. `--write` creates a new root `AGENTS.md` exclusively.
The generator looks for stack markers, common package scripts, language
manifests, Make targets and a project README. It suggests commands for the
root and simple directory names up to two levels deep. It never copies script
bodies or runs the suggested commands. Review test runners, dependencies,
directory assumptions and project-specific requirements before adopting it.
Use `--fix` on a standard audit to create a starter only when no recognized
instruction files exist anywhere in the project.

## Understand the score

Projects with no non-empty instructions are **unscored** (`score: null`).
Missing guides still trigger `no-instructions`. A root guide with at least
one static match is eligible for 100. The ceiling is 80 if the scan cannot
confirm any link, script, command path or target. Scoped guides without a
root guide have a ceiling of 70. These are local scoring heuristics.
See `coverage.rootGuide`, `coverage.verified` and `coverage.ceiling` in JSON.
A passing status describes diagnostics, independent of the score ceiling.

## Check Cargo workspaces

The scanner parses `Cargo.toml` locally and recognizes literal members, basic
member globs and exclusions. It checks explicit `-p`, `--package` and
`--manifest-path` arguments in common commands such as `cargo test -p core`.
It reports missing literal members and malformed manifests. No Rust toolchain
is required. It does not resolve dependency-inferred membership, custom aliases,
registry package specifications or runtime feature combinations. For Cargo
semantics see [workspaces](https://doc.rust-lang.org/cargo/reference/workspaces.html)
and [package selection](https://doc.rust-lang.org/cargo/commands/cargo-check.html).

## Inspect an agent's project context

```sh
npx agentfile-doctor inspect --agent codex --target src/cli.ts
npx agentfile-doctor inspect ../my-app --agent claude --target . --json
npx agentfile-doctor optimize --agent codex --target src
```

The directory argument is the project root. Pass an existing file or directory
inside it as `--target`. The default target is the root. A file target uses its
parent directory for ancestor selection and its name for rule matching.

The inspector estimates project-local context. It never starts a client, reads
global settings or queries a model. It lists selected files and reports skipped
candidates on the target path. Profiles are simplified defaults.

| Profile                                                                                                         | Local selection model                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Codex](https://developers.openai.com/codex/guides/agents-md/)                                                  | From root to target, take a non-empty `AGENTS.override.md` before `AGENTS.md` in each directory. Estimate the default combined 32 KiB cap and flag truncation.                                |
| [Claude](https://code.claude.com/docs/en/memory)                                                                | Select `CLAUDE.md`, `CLAUDE.local.md` and `.claude/CLAUDE.md`. Fall back to `AGENTS.md` if no Claude guide exists on that path. Include rules with no `paths` restriction or a matching file. |
| [Gemini](https://geminicli.com/docs/core/)                                                                      | Select `GEMINI.md` along the ancestor chain.                                                                                                                                                  |
| [Cursor](https://cursor.com/docs/context/rules)                                                                 | Include ancestor `AGENTS.md`, legacy `.cursorrules` and `.mdc` rules with `alwaysApply: true` or matching `globs`.                                                                            |
| [Copilot](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions) | Select the nearest `AGENTS.md`, repository guides and matching `applyTo` instructions.                                                                                                        |

Claude and Gemini expand simple relative `@file.md` imports once, subject to a
five-level depth limit and a 100-file selection threshold for imports.
Conditional rules use basic positive globs against a file target. Manual rules,
runtime decisions, custom filenames and global instructions are outside this
model. A profile can differ from a particular client or session.

### Token savings and conflicts

`optimize` lists repeated instructions by potential savings, shows both line
locations and estimates the remaining token count. It does not modify any text.
A duplicate is a prose line with matching text after whitespace normalization,
at least 24 characters long or a recognized directive. Headings and fenced code
are excluded. Estimates use four UTF-8 bytes per token. Review scope before
removing a repeated instruction.

The standard audit checks for incompatible English directives in guides in
the same directory, including opposing rules such as “Always run tests” and
“Never run tests” and competing package manager choices. Scoped rules and
overrides are checked separately. Inspection also checks across files in the
selected context. A deliberate local exception may produce a warning. The
detector cannot reason about arbitrary paraphrases or conditions.

`inspect` and `optimize` accept `--json`, `--strict` and `--max-tokens N`.
Strict mode fails on duplicates and warnings. JSON includes `selected`,
`skipped`, `duplicates`, `estimatedTokens`, `estimatedSavings`, `optimizedTokens`,
`overBudget` and `findings`. Optimization adds ranked `recommendations`.

## Sync shared instructions

```sh
npx agentfile-doctor sync
npx agentfile-doctor sync --agent gemini --write
npx agentfile-doctor sync --agent gemini --check
```

Start with a handwritten `AGENTS.md`, or pass `--source team.md` to use another
Markdown file at the root. Review the preview before using `--write`. Use
`--agent` to select one destination. Without it, sync targets every profile
except the source itself.

| Agent   | Generated file                                            |
| ------- | --------------------------------------------------------- |
| Codex   | `AGENTS.md`                                               |
| Claude  | `CLAUDE.md`                                               |
| Gemini  | `GEMINI.md`                                               |
| Cursor  | `.cursor/rules/agent-doctor.mdc` with `alwaysApply: true` |
| Copilot | `.github/copilot-instructions.md`                         |

Sync copies the full source and adjusts simple relative Markdown references
for nested destinations. Use targeted sync for clients that already load
`AGENTS.md` to avoid duplicate instructions. Only share content that belongs
in every destination.

Generated files end with a checksum comment. If a destination was edited by
hand or has no matching checksum, the plan is blocked before writing any
files. Merge changes manually. Sync rejects symlinks and hard links.
Each update uses a temporary file and rename. An I/O failure can leave a
partially applied plan. Rerun the preview after resolving it.

`--check` exits 1 for pending changes or a blocked plan, with no writes.
`--json` returns actions and paths without source text. No command publishes
or pushes files.

## Check commands across languages

The regular audit and both context commands recognize these examples in
inline code and shell snippets. Missing targets and paths produce warnings.

| Tool            | Static check                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Laravel and PHP | Check the entry file for `php artisan test` or `php scripts/task.php`. Artisan subcommand registration is not evaluated. |
| Composer        | Match `composer run test` and `composer run-script test` against declared scripts.                                       |
| Python          | Check script paths, `pytest tests/x.py::test_case` and `python -m pytest tests`. No collection or imports.               |
| Go              | Check local paths such as `go run cmd/main.go`, `go build ./cmd` and `go test ./pkg/...`.                                |
| Docker          | Check `docker build -f Dockerfile.dev .` and common `docker compose` or `docker-compose` service names.                  |
| Make            | Match `make build test` against literal Makefile targets. Dynamic targets and includes are skipped.                      |

Manifest checks use the nearest recognized file at or above the guide's scope.
Absent manifests are skipped. Path checks use that scope as their working
directory. Shell expansion, non-default manifest flags, dynamic build rules,
remote packages and full Compose merging are outside the checks.

## Check only new findings

Suppose your repository has two errors and one warning. You want to review a
new pull request without requiring the contributor to fix all three.

```sh
npx agentfile-doctor . --save-baseline before.json
# Edit the project, then compare it with the original scan.
npx agentfile-doctor . --baseline before.json --strict
```

If the change fixes two issues, keeps one and adds a broken link, you see
only the new link in the detailed output.

```text
ERROR  AGENTS.md:3  missing-file
  Local reference "deploy.md" does not exist.

1 new  ·  1 existing  ·  2 resolved
```

The comparison matches file, rule, severity and diagnostic text. Moving
a finding to another line leaves it matched. Extra copies count as new.
Changing paths, scan options or diagnostic wording can change the result.
Use the same project root, CLI version and token budget for both scans.

The score and JSON report always cover the full scan. With `--baseline`,
JSON adds `baseline.existing`, `baseline.resolved` and `baseline.newFindings`.
Only new errors affect the exit code, plus new warnings under `--strict`.

## GitHub Actions

Save this workflow as `.github/workflows/agent-doctor.yml` to check pull
requests with the [released action](https://github.com/settavut/agentfile-doctor/releases/tag/v0.5.0).

```yaml
name: Agent Doctor
on: [pull_request]
permissions:
  contents: read
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: settavut/agentfile-doctor@v0.5.0
        with:
          strict: true
```

Add `baseline: before.json` under `with` if your repository includes a
reviewed baseline.

Available inputs include `path`, `strict`, `deep`, `baseline`, `max-tokens`, `github-annotations` and `node-version`. The action exposes `score`, `errors`, `warnings` and `exit-code` outputs and emits inline annotations on pull requests.

Or run the CLI directly after installing it as a development dependency:

```yaml
- name: Check agent instructions
  run: npx --no-install agentfile-doctor . --github --baseline before.json --strict
```

Create `before.json` once from a reviewed revision and inspect the report
before committing it. Review baseline changes like code changes. Remove
resolved entries when refreshing the baseline so reintroduced errors are
visible. Omit `--baseline before.json` to check every finding.

## CLI

```text
agentfile-doctor [directory] [options]
```

| Option                 | Behavior                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `--deep`               | Trace optional Markdown reading.                                                                       |
| `--json`               | Print a machine-readable report.                                                                       |
| `--github`             | Emit GitHub Actions annotations. Mutually exclusive with `--json`.                                     |
| `--save-baseline FILE` | Save a full JSON report to a new file and exit successfully. Can also use `--deep` and `--max-tokens`. |
| `--baseline FILE`      | Compare with a saved report and gate on new findings.                                                  |
| `--strict`             | Treat warnings as failures.                                                                            |
| `--max-tokens N`       | Set the per-file warning threshold. Default 8,000.                                                     |
| `--fix`                | Create a starter root `AGENTS.md` if no supported instructions exist and inventory succeeded.          |
| `--help`, `--version`  | Print usage or the package version.                                                                    |

The directory defaults to the current working directory. Baseline paths are
relative to the working directory. Neither audit write option overwrites existing
files. The starter uses detected project files and defaults to
npm when the package manager is unknown. Review it before use.

Exit **0** means checks passed or a baseline was saved, **1** means checks
failed, and **2** means a usage or operational error. Operational errors go
to stderr. The score starts at 100, subtracts 15 per error and 5 per warning,
then applies the [coverage ceiling](#understand-the-score) and stops at zero.

## What gets checked

- **Commands.** `npm`, `pnpm`, `yarn` and `bun` script commands in inline code and shell examples are checked against the nearest `package.json`. Explicit directory flags (`-C`, `--dir`, `--prefix`, `--cwd`), `cd` changes inside shell blocks (including `cd ../..`), and simple workspace selectors (`--filter`, `-w`, `--workspace`, `yarn workspace`) resolve against the targeted package. When a script in a nested guide is missing from the nearest manifest but exists in a compatible ancestor `package.json`, Agent Doctor reports an `ancestor-script` warning instead of a `missing-script` error. Package manager checks use `packageManager` or an unambiguous lockfile. Script checks require a manifest. Complex shell pipelines and glob filter expressions are skipped.
- **References.** Relative Markdown links, images, link definitions and simple `@path/to/file.md` imports resolve from the instruction file. External URLs, absolute paths and heading anchors are ignored. Links outside the root or through symlinks produce warnings. The repository audit checks references without expanding imports.
- **Context.** Empty or long files trigger warnings. The estimate uses one token per four UTF-8 bytes, summed across discovered files. Model token counts and loaded instructions vary.
- **MCP.** Checks server maps, a nonempty command or URL field and the shape of optional arguments. Same-name definitions in the same project directory are compared field by field. Client-specific options can produce legitimate differences. No connections or server launches occur.

### Discovered files

| Type         | Names and patterns                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instructions | `AGENTS.md`, `AGENTS.override.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules`                                                                   |
| Scoped rules | `.claude/CLAUDE.md`, `.claude/rules/**/*.md`, `.cursor/rules/**/*.mdc` or `.md`, `.github/copilot-instructions.md`, `.github/instructions/**/*.instructions.md` |
| MCP          | `.codex/config.toml`, `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `.gemini/settings.json`                                                              |

Discovery walks subdirectories while respecting `.gitignore` rules (unless
`respectGitignore` is set to `false` in `.agentdoctor.json`) and any custom
`ignore` patterns. It always skips symlinks, VCS metadata and common dependency
and build folders such as `node_modules`, `vendor` and `dist`. A relevant file
larger than 1 MiB produces an error. Scan a specific project directory.

Scans never execute instructions or send data over the network.
Reports include file paths, referenced names, script names and MCP server
names. MCP definition values are omitted. Check reports before sharing.

## Contributing

Browse the [public beta roadmap](https://github.com/settavut/agentfile-doctor/issues/8)
or pick a [good first issue](https://github.com/settavut/agentfile-doctor/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22).

Run `npm run check` in this repository for tests, formatting and a strict
self-scan. See [contribution notes](CONTRIBUTING.md), [roadmap](ROADMAP.md),
[security policy](SECURITY.md), [code of conduct](CODE_OF_CONDUCT.md) and the
[changelog](CHANGELOG.md). Licensed under [MIT](LICENSE).
