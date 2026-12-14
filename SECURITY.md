# Security policy

## Supported versions

Agent Doctor is pre-1.0. Security fixes ship in the latest `0.5.x` patch
release. Older versions do not receive backports.

| Version | Supported          |
| ------- | ------------------ |
| `0.5.x` | :white_check_mark: |
| `< 0.5` | :x:                |

## Security model

Agent Doctor audits a project by reading files and printing a report. It is
designed to run on repositories and configuration files you do not trust.

- **Local and read-only by default.** A scan reads instruction files, MCP
  configurations, manifests and referenced Markdown. It writes only when you
  ask: `--fix`, `--save-baseline`, `--html`, `badge --output`,
  `generate --write` and `sync --write`. Review those outputs before sharing
  or committing them.
- **Instructions and MCP files are data.** Agent instructions, rule files,
  prompts, commands and MCP server definitions are parsed as untrusted text.
  Nothing in them is executed, sourced, imported or evaluated.
- **No execution, no network.** The CLI never runs a script from an audited
  repository, never starts a configured MCP server and never opens a network
  connection. External links are reported, not fetched.
- **Diagnostics omit values.** Findings reference files, lines, rule IDs,
  script names and MCP server names. MCP configuration values such as
  commands, arguments, environment variables, URLs and headers are omitted,
  and the CLI never echoes parser lines that might contain secrets. Reports
  still include local paths. Check a report before sharing it.

Agent Doctor detects stale or inconsistent instructions. It does not detect
malware, prompt injection, leaked secrets or whether a referenced file is
safe to open.

The GitHub Action in [`action.yml`](action.yml) builds the CLI from the
checked-out action and passes every input through environment variables.
User input is never interpolated into shell code.

## Reporting a vulnerability

Please report vulnerabilities privately through
[GitHub Security Advisories](https://github.com/settavut/agentfile-doctor/security/advisories/new)
on `settavut/agentfile-doctor`. Do not open a public issue for a security
problem.

Include:

- The affected version and command or workflow that triggers the problem.
- A minimal reproduction using synthetic files. Remove credentials, private
  URLs and personal paths first.
- The impact you observed or expect, such as unexpected file writes, command
  execution or network access.

Reports are acknowledged within three business days. Confirmed issues are
fixed in the next `0.5.x` patch release when possible, and the reporter is
credited in the changelog unless they prefer otherwise.
