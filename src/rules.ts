import { parseArgs } from "node:util";

export type RuleInfo = {
  id: string;
  defaultSeverity: "error" | "warning";
  category: string;
  summary: string;
  why: string;
  example: string;
  fix: string;
};

export const rules: readonly RuleInfo[] = [
  {
    id: "no-instructions",
    defaultSeverity: "error",
    category: "instructions",
    summary: "No instruction files were found anywhere in the project.",
    why: "Without project guidance, coding agents fall back to generic habits and need the build, test and safety notes repeated in every prompt.",
    example:
      "A repository has a README but no AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules or .windsurfrules.",
    fix: "Add an AGENTS.md with the commands and conventions agents should follow, or run agentfile-doctor . --fix to create a starter.",
  },
  {
    id: "empty-instructions",
    defaultSeverity: "warning",
    category: "instructions",
    summary: "An instruction file exists but contains no text.",
    why: "An empty guide wastes a lookup and usually means a placeholder was committed instead of real guidance. A project with only empty guides is scored as unscored.",
    example: "AGENTS.md was created with touch and never filled in.",
    fix: "Write project-specific instructions in the file, or delete it so the audit reports the missing guidance honestly.",
  },
  {
    id: "context-budget",
    defaultSeverity: "warning",
    category: "context",
    summary: "An instruction file is larger than the per-file token budget.",
    why: "Large guides consume context on every request and dilute the instructions that matter. The estimate uses one token per four UTF-8 bytes and the default budget is 8,000 tokens per file.",
    example:
      "AGENTS.md is 48,000 bytes, about 12,000 tokens, with the default budget of 8,000.",
    fix: "Move detailed or task-specific guidance into a scoped guide that loads only for its directory, or raise the budget with --max-tokens.",
  },
  {
    id: "invalid-link",
    defaultSeverity: "error",
    category: "references",
    summary:
      "A local Markdown reference has malformed URL encoding or an invalid path.",
    why: "A reference that cannot be decoded cannot be resolved by an agent either, so the linked content is never read.",
    example: "@docs/%E0%A4%A.md contains an incomplete percent escape.",
    fix: "Replace the reference with the plain path or a correctly percent-encoded URL.",
  },
  {
    id: "missing-file",
    defaultSeverity: "error",
    category: "references",
    summary:
      "A relative Markdown link, image or @import points to a file that does not exist.",
    why: "An agent that follows the reference finds nothing, and the missing document often holds the commands or conventions the agent needs.",
    example:
      "See [deployment](docs/deploy.md) after docs/deploy.md moved to docs/guides/deploy.md.",
    fix: "Restore the file or update the reference to its current path.",
  },
  {
    id: "unchecked-link",
    defaultSeverity: "warning",
    category: "references",
    summary:
      "A local reference leaves the project root or passes through a symbolic link, so it was not checked.",
    why: "Scans stay inside the project tree and never follow symbolic links, so the target cannot be confirmed and a sandboxed agent may not reach it either.",
    example: "[handbook](../shared/handbook.md) points outside the repository.",
    fix: "Copy the referenced document into the project, or link to a stable URL instead.",
  },
  {
    id: "package-manager",
    defaultSeverity: "warning",
    category: "commands",
    summary:
      "A documented command uses a package manager that differs from the one the project declares.",
    why: "Running the wrong manager creates extra lockfiles and inconsistent installs. The declared manager comes from the packageManager field or an unambiguous lockfile.",
    example:
      'AGENTS.md says `yarn install` while package.json declares "packageManager": "pnpm@9".',
    fix: "Change the documented command to the declared manager, or switch the project and update package.json and the lockfile together.",
  },
  {
    id: "mixed-managers",
    defaultSeverity: "warning",
    category: "commands",
    summary:
      "Instruction files in the same directory use different package managers with no declared one.",
    why: "Without a packageManager field or a single lockfile to settle the choice, conflicting commands produce different dependency trees on different machines.",
    example:
      "AGENTS.md runs `npm test` while CLAUDE.md in the same directory runs `pnpm test`.",
    fix: "Standardize the instructions on one manager and declare it in package.json or a lockfile.",
  },
  {
    id: "missing-script",
    defaultSeverity: "error",
    category: "commands",
    summary:
      "A documented npm, pnpm, yarn or bun command names a script that the nearest package.json does not define.",
    why: "Agents run documented commands verbatim. A missing script fails the task and can push the agent to improvise a different command.",
    example:
      "AGENTS.md says `npm run typecheck` but package.json only defines build and test.",
    fix: "Add the script to package.json, or update the instruction to an existing script.",
  },
  {
    id: "ancestor-script",
    defaultSeverity: "warning",
    category: "commands",
    summary:
      "A documented script is missing from the nearest package.json, but exists in an ancestor manifest.",
    why: "In a monorepo, nested guides often mention root-orchestrated scripts without stating the working directory. Running the command inside the package directory fails even though the script exists at the repository root.",
    example:
      "packages/web/AGENTS.md says `pnpm test:e2e`, which is defined in root package.json rather than packages/web/package.json.",
    fix: "Pass an explicit directory flag such as `pnpm -C ../.. test:e2e`, run `cd ../..` in a shell block, or override `ancestor-script` in .agentdoctor.json.",
  },
  {
    id: "missing-command-path",
    defaultSeverity: "warning",
    category: "commands",
    summary:
      "A documented PHP, Python, pytest, Go or Docker command references a local path that does not exist.",
    why: "A command that targets a moved or misspelled file fails before the real check runs. Paths are resolved from the instruction file's directory.",
    example:
      "AGENTS.md says `python scripts/migrate.py` but the script lives at scripts/db/migrate.py.",
    fix: "Correct the path in the instruction, or move the file back.",
  },
  {
    id: "missing-composer-target",
    defaultSeverity: "warning",
    category: "commands",
    summary:
      "A documented composer run command names a script that the nearest composer.json does not declare.",
    why: "Composer stops with an unknown script, and the agent may fall back to guessing at the right command.",
    example:
      "AGENTS.md says `composer run analyse` but composer.json declares only test.",
    fix: "Add the script to composer.json, or reference an existing script.",
  },
  {
    id: "missing-make-target",
    defaultSeverity: "warning",
    category: "commands",
    summary:
      "A documented make command names a target that the nearest Makefile does not define.",
    why: "Make stops with no rule to make target. Makefiles that use include directives or pattern rules are skipped because their targets cannot be read statically.",
    example:
      "AGENTS.md says `make lint` but the Makefile only defines build and test.",
    fix: "Add the target to the Makefile, or point the instruction at an existing target.",
  },
  {
    id: "missing-compose-target",
    defaultSeverity: "warning",
    category: "commands",
    summary:
      "A documented docker compose command names a service that the nearest Compose file does not define.",
    why: "Compose fails with no such service, so the agent cannot run the intended container.",
    example:
      "AGENTS.md says `docker compose up api` but compose.yaml only defines web and db.",
    fix: "Add the service to the Compose file, or update the instruction.",
  },
  {
    id: "invalid-command-manifest",
    defaultSeverity: "error",
    category: "commands",
    summary:
      "A composer.json or Compose file could not be parsed, so its scripts or services could not be checked.",
    why: "A manifest that fails to parse also fails for the tool itself, and every documented command that depends on it becomes unverifiable.",
    example: "compose.yaml has a duplicated key or invalid indentation.",
    fix: "Validate the file with its tool, such as docker compose config, and fix the syntax.",
  },
  {
    id: "invalid-cargo",
    defaultSeverity: "error",
    category: "cargo",
    summary: "A Cargo.toml has no readable package or workspace declaration.",
    why: "Cargo cannot build without a package or workspace table, and the scanner cannot resolve packages for documented cargo commands.",
    example:
      "Cargo.toml has a package table without a name and no workspace table.",
    fix: "Add a package name or a workspace table, then confirm with cargo metadata.",
  },
  {
    id: "missing-cargo-member",
    defaultSeverity: "warning",
    category: "cargo",
    summary:
      "A literal workspace member entry points to a directory without a Cargo.toml.",
    why: "Cargo errors on a missing member, so the workspace does not load until the entry is fixed.",
    example:
      'members = ["crates/core"] but crates/core/Cargo.toml does not exist.',
    fix: "Remove or correct the member entry, or add the missing crate manifest.",
  },
  {
    id: "missing-cargo-manifest",
    defaultSeverity: "warning",
    category: "cargo",
    summary:
      "A documented cargo command passes --manifest-path for a file that does not exist.",
    why: "Cargo cannot find the manifest, so the documented command fails before any check runs.",
    example:
      "AGENTS.md says `cargo test --manifest-path crates/cli/Cargo.toml` after the crate was renamed.",
    fix: "Update the path, or remove the flag to use the nearest manifest.",
  },
  {
    id: "missing-cargo-package",
    defaultSeverity: "warning",
    category: "cargo",
    summary:
      "A documented cargo command selects a package that no Cargo.toml in the project declares.",
    why: "Cargo reports that the package specification did not match, and the check never runs.",
    example:
      "AGENTS.md says `cargo test -p core` but the crate is named agent-doctor-core.",
    fix: "Use the declared package name, or rename the crate and update the instruction.",
  },
  {
    id: "instruction-conflict",
    defaultSeverity: "warning",
    category: "analysis",
    summary:
      "Two instructions in the same scope give opposing directions or prefer different package managers.",
    why: "An agent cannot satisfy both and picks one unpredictably. A deliberate exception should be stated in a single place.",
    example:
      "AGENTS.md says “Always run tests before committing” while CLAUDE.md in the same directory says “Never run tests”.",
    fix: "Keep one direction, or reword the exception so it is clearly scoped and does not read as a blanket rule.",
  },
  {
    id: "invalid-mcp",
    defaultSeverity: "error",
    category: "mcp",
    summary:
      "An MCP configuration file cannot be parsed, has the wrong shape or defines an incomplete server.",
    why: "A malformed server entry may be silently ignored by a client or fail to start, so the agent loses a tool it was told it has.",
    example:
      ".mcp.json defines a server with neither a command nor a url, or passes args as a string instead of an array.",
    fix: "Give each server a non-empty command or url and use a string array for args, following the client's schema.",
  },
  {
    id: "mcp-drift",
    defaultSeverity: "warning",
    category: "mcp",
    summary:
      "The same MCP server is defined differently in two configuration files for the same scope.",
    why: "Clients read different files, so the same server can behave differently or fail in one client and work in another.",
    example:
      ".cursor/mcp.json gives the fetch server different args than .mcp.json.",
    fix: "Align the definitions, or keep client-specific differences minimal and intentional.",
  },
  {
    id: "file-too-large",
    defaultSeverity: "error",
    category: "inventory",
    summary:
      "A relevant instruction or configuration file is larger than 1 MiB and was skipped.",
    why: "A file that large cannot be useful context and would dominate the scan, so it is excluded rather than parsed.",
    example: "AGENTS.md contains a pasted 3 MiB data table.",
    fix: "Move bulk data out of instruction and configuration files and link to it.",
  },
  {
    id: "invalid-manifest",
    defaultSeverity: "error",
    category: "inventory",
    summary:
      "A package.json is not a JSON object with an optional scripts object.",
    why: "npm cannot read it and documented scripts cannot be checked against it.",
    example:
      "package.json has scripts as an array, or a trailing comma that breaks JSON.",
    fix: "Fix the JSON so package.json is an object and scripts is an object.",
  },
  {
    id: "empty-context",
    defaultSeverity: "warning",
    category: "context",
    summary:
      "An inspect or optimize run found no instructions that apply to the selected agent profile and target.",
    why: "The agent opens the target with no project guidance at all, which is easy to miss until it behaves generically.",
    example:
      "inspect --agent gemini on a project that only has AGENTS.md, because Gemini reads GEMINI.md.",
    fix: "Add the instruction file the profile reads, or run sync to copy AGENTS.md into it.",
  },
  {
    id: "context-truncated",
    defaultSeverity: "warning",
    category: "context",
    summary:
      "The Codex instruction selection exceeds the default 32 KiB limit and would be truncated.",
    why: "Instructions beyond the limit are dropped silently, so later sections never reach the model.",
    example:
      "Root and scoped AGENTS.md files total 40 KiB for a target deep in the repository.",
    fix: "Shorten the root guide and move details into scoped guides that load only for their directory.",
  },
  {
    id: "invalid-config",
    defaultSeverity: "error",
    category: "config",
    summary:
      "The .agentdoctor.json configuration file is not valid or uses unsupported values.",
    why: "An unreadable configuration means the scan does not run with the settings the project intended, so its results cannot be trusted.",
    example:
      ".agentdoctor.json sets a rule severity to info, which is not one of off, warning or error.",
    fix: "Correct the file. Rule severities must be off, warning or error, and maxTokens must be a positive integer.",
  },
];

export const ruleMap: ReadonlyMap<string, RuleInfo> = new Map(
  rules.map((rule) => [rule.id, rule]),
);

export function getRule(id: string): RuleInfo | undefined {
  return ruleMap.get(id);
}

function list() {
  const idWidth = Math.max(...rules.map((r) => r.id.length));
  const categoryWidth = Math.max(...rules.map((r) => r.category.length));
  const lines = [`Agent Doctor · ${rules.length} rules`, ""];
  for (const r of rules)
    lines.push(
      `  ${r.id.padEnd(idWidth)}  ${r.defaultSeverity.padEnd(7)}  ${r.category.padEnd(categoryWidth)}  ${r.summary}`,
    );
  lines.push(
    "",
    'Run "agentfile-doctor explain <rule>" for details and configuration.',
  );
  return lines.join("\n");
}

function detail(rule: RuleInfo) {
  return [
    rule.id,
    "",
    `Severity   ${rule.defaultSeverity} (default)`,
    `Category   ${rule.category}`,
    `Summary    ${rule.summary}`,
    "",
    "Why it matters",
    rule.why,
    "",
    "Example",
    rule.example,
    "",
    "How to fix",
    rule.fix,
    "",
    ".agentdoctor.json",
    JSON.stringify({ rules: { [rule.id]: "off" } }, null, 2),
    'Set the rule to "off", "warning" or "error" to override the default.',
  ].join("\n");
}

export function explain(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { json: { type: "boolean" } },
  });
  if (positionals.length > 1) throw new Error("Pass at most one rule ID.");
  const id = positionals[0];
  if (id === undefined) {
    console.log(values.json ? JSON.stringify({ rules }, null, 2) : list());
    return;
  }
  const rule = ruleMap.get(id);
  if (!rule)
    throw new Error(
      `Unknown rule "${id}". Run "agentfile-doctor explain" to list all rules.`,
    );
  console.log(values.json ? JSON.stringify(rule, null, 2) : detail(rule));
}
