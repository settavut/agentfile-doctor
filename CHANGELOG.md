# Changelog

## [0.5.1](https://github.com/settavut/agentfile-doctor/releases/tag/v0.5.1) · 2026-12-16

- Warn with `ancestor-script` instead of a hard `missing-script` error when a nested guide references a script defined in a compatible ancestor `package.json` (closes #9, suggested by `@hyunki-bridge`).
- Resolve explicit directory flags (`pnpm -C`/`--dir`, `npm --prefix`, `yarn --cwd`, `bun --cwd`), parent `cd ../..` lines in shell blocks, and workspace selectors (`--filter`, `-w`/`--workspace`, `yarn workspace`) before looking up `package.json`.
- Recognize bare `pnpm`/`yarn`/`bun` scripts (such as `pnpm test:e2e`) without flagging built-in CLI subcommands.
- Document `ancestor-script` in `explain` and `.agentdoctor.json` rule validation.

## [0.5.0](https://github.com/settavut/agentfile-doctor/releases/tag/v0.5.0) · Public beta · 2026-12-14

- Publish the first [npm package](https://www.npmjs.com/package/agentfile-doctor/v/0.5.0) and tagged GitHub Action.

- Configure project ignores, token budgets and per-rule severities with `.agentdoctor.json`.
- Respect `.gitignore` rules during discovery and `--deep` reference tracing (configurable with `respectGitignore`).
- Explain any rule ID or list all rules with `explain [rule] [--json]`.
- Generate SVG, Shields.io endpoint JSON or Markdown health score badges with `badge`.
- Add a composite GitHub Action (`action.yml`) with structured outputs and safe environment-based input handling.
- Fix workspace discovery when a parent directory contains loose `.py` files alongside nested repositories.
- Fix baseline matching for `instruction-conflict` by including the conflicting directive topic or package managers in the diagnostic message.
- Add `SECURITY.md`, `CODE_OF_CONDUCT.md`, `ROADMAP.md`, Dependabot config, cross-OS CI matrix and a GitHub social preview banner.

## 0.4.0 (local preview)

- Scan multiple projects with `workspace` and filter offline HTML reports.
- Trace optional Markdown reading independently with `--deep`.
- Preview stack-aware guides using `generate` and create them with `--write`.
- Check Cargo workspaces, package selectors and manifest paths statically.
- **JSON change** Empty or missing guides now return `score: null`. Coverage limits the maximum score when evidence is limited.

## 0.3.0 (local preview)

- Inspect local project context for Codex, Claude, Gemini, Cursor and Copilot.
- Estimate token savings and rank duplicate instructions with `optimize`.
- Flag opposing directives and package manager choices.
- Preview, check or write shared instructions with `sync`.
- Check static Laravel, PHP, Composer, Python, Go, Docker and Make commands.

## 0.2.0 (local preview)

- Save a scan with `--save-baseline` and check only new findings with `--baseline`.
- Emit file and line annotations using `--github`.
- Run `npm run demo` to see a simulated pull request in a temporary project.

## 0.1.0 (local preview)

- Check instructions, package scripts, local references and MCP definitions.
- Report scores, estimated context size and diagnostics as text or JSON.
- Generate a starter `AGENTS.md` with `--fix`.
