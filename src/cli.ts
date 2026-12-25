#!/usr/bin/env node
import { parseArgs, stripVTControlCharacters } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { audit, type Report } from "./audit.js";
import { compare, loadBaseline, type Comparison } from "./baseline.js";
import { workspace } from "./workspace.js";
import { generate } from "./generate.js";
import { features } from "./features.js";
import { annotations } from "./github.js";
import { explain } from "./rules.js";
import { badge } from "./badge.js";

const help = `Agent Doctor · check project instructions and MCP settings

Usage  agentfile-doctor [directory] [options]
       agentfile-doctor workspace [directories...] [--html FILE] [--deep] [--json]
       agentfile-doctor generate [directory] [--write] [--json]
       agentfile-doctor inspect [directory] [--agent name] [--target path]
       agentfile-doctor optimize [directory] [--agent name] [--target path]
       agentfile-doctor sync [directory] [--source FILE] [--agent name] [--check | --write]
       agentfile-doctor explain [rule] [--json]
       agentfile-doctor badge [directory] [--format svg|json|markdown] [--output FILE] [--force]

Profiles  codex (inspection default), claude, gemini, cursor, copilot
  inspect and optimize accept --strict, --max-tokens and --json.
  sync previews all destinations by default. --write applies changes.
  --source defaults to AGENTS.md. Use --json for a machine-readable plan.
  explain lists all rules or explains one rule ID in detail.
  badge outputs an SVG, Shields.io JSON or Markdown health score badge.

Audit options

  --deep             Trace additional Markdown reading in audits, inspect, optimize and workspace
  --fix              Create a starter AGENTS.md if no instructions exist
  --json             Print a machine-readable report
  --github           Emit GitHub Actions annotations
  --save-baseline <file>  Save the current report to a new file
  --baseline <file>  Report and fail on new findings only
  --strict           Fail on warnings as well as errors
  --max-tokens <n>   Warn above this estimated per-file budget (default 8000)
  -h, --help         Show usage
  -v, --version      Show version

Examples

  agentfile-doctor .
  agentfile-doctor explain missing-script

Exit codes  0 passed or saved  ·  1 failed checks  ·  2 usage or filesystem error`;

function count(n: number, noun: string) {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function summary(r: Report, diff?: Comparison) {
  if (diff)
    return `${diff.newFindings.length} new  ·  ${diff.existing} existing  ·  ${diff.resolved} resolved`;
  return r.findings.length
    ? `${count(r.errors, "error")}  ·  ${count(r.warnings, "warning")}`
    : "All checks passed.";
}

function human(r: Report, diff?: Comparison) {
  const ansi = process.stdout.isTTY && process.env.NO_COLOR === undefined;
  const tint = (code: number, text: string) =>
    ansi ? `\x1b[${code}m${text}\x1b[0m` : text;
  const clean = (s: string) =>
    stripVTControlCharacters(s).replace(
      /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
      "?",
    );
  const lines = [
    tint(1, "Agent Doctor") +
      "   " +
      tint(
        r.errors ? 31 : r.warnings ? 33 : 32,
        r.score === null ? "Unscored" : `${r.score}/100`,
      ),
    `${count(r.instructions.length, "instruction file")}  ·  ${count(r.servers, "MCP server")}  ·  ~${count(r.estimatedTokens, "token")}`,
    "",
  ];
  if (r.stack.length) lines.push("Stack · " + r.stack.join(", "));
  if (r.score !== null)
    lines.push(
      `Static matches · ${r.coverage.verified} · Score ceiling ${r.coverage.ceiling}`,
    );
  if (r.references)
    lines.push(
      `Additional reading · ~${r.references.additionalTokens} tokens in ${r.references.files.length} files${r.references.limited ? " (partial)" : ""}`,
    );
  for (const file of r.created) lines.push(tint(32, `Created ${file}`), "");
  for (const f of diff?.newFindings ?? r.findings) {
    lines.push(
      tint(f.severity === "error" ? 31 : 33, f.severity.toUpperCase()) +
        `  ${clean(f.file)}:${f.line}  ${tint(36, f.rule)}`,
      "  " + clean(f.message),
      "",
    );
  }
  lines.push(r.findings.length ? summary(r, diff) : tint(32, summary(r, diff)));
  return lines.join("\n");
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (
    command &&
    [
      "inspect",
      "optimize",
      "sync",
      "workspace",
      "generate",
      "explain",
      "badge",
    ].includes(command)
  ) {
    if (args.includes("--help") || args.includes("-h"))
      return console.log(help);
    if (command === "workspace") return workspace(args);
    if (command === "explain") return explain(args);
    if (command === "badge") return badge(args);
    if (command === "generate") {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: { write: { type: "boolean" }, json: { type: "boolean" } },
      });
      if (positionals.length > 1)
        throw new Error("Choose one project directory.");
      const result = generate(positionals[0] ?? ".", !!values.write);
      console.log(
        values.json
          ? JSON.stringify(result, null, 2)
          : result.written
            ? "Created AGENTS.md"
            : result.text,
      );
      if (result.issues.length) {
        console.error(
          "Resolve inventory issues before writing. Run the project audit for details.",
        );
        process.exitCode = 1;
      }
      return;
    }
    return features(command, args);
  }
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      json: { type: "boolean" },
      deep: { type: "boolean" },
      github: { type: "boolean" },
      baseline: { type: "string" },
      "save-baseline": { type: "string" },
      strict: { type: "boolean" },
      fix: { type: "boolean" },
      "max-tokens": { type: "string" },
    },
  });
  if (values.help) return console.log(help);
  if (values.version)
    return console.log(
      JSON.parse(
        readFileSync(new URL("../package.json", import.meta.url), "utf8"),
      ).version,
    );
  const maxTokens =
    values["max-tokens"] === undefined
      ? undefined
      : Number(values["max-tokens"]);
  if (
    positionals.length > 1 ||
    (maxTokens !== undefined &&
      (!Number.isSafeInteger(maxTokens) || maxTokens < 1))
  )
    throw new Error(
      "Pass one directory and a positive integer for --max-tokens.",
    );
  const root = positionals[0] ?? ".";
  const save = values["save-baseline"];
  if (values.json && values.github)
    throw new Error("Choose either --json or --github.");
  if (
    save !== undefined &&
    (values.baseline !== undefined ||
      values.fix ||
      values.github ||
      values.json ||
      values.strict)
  )
    throw new Error("Use --save-baseline alone or with --max-tokens.");
  const previous =
    values.baseline === undefined ? undefined : loadBaseline(values.baseline);
  const result = audit(root, { fix: values.fix, maxTokens, deep: values.deep });
  if (save !== undefined) {
    writeFileSync(save, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
    console.log("Baseline saved. " + summary(result));
    return;
  }
  const diff = previous ? compare(previous, result.findings) : undefined;
  const active = diff?.newFindings ?? result.findings;
  if (values.github) {
    console.log(
      [...annotations(root, active), summary(result, diff)].join("\n"),
    );
  } else if (values.json) {
    console.log(JSON.stringify({ ...result, baseline: diff }, null, 2));
  } else console.log(human(result, diff));
  if (active.some((f) => f.severity === "error" || values.strict))
    process.exitCode = 1;
}
try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : "Audit failed.";
  console.error(
    "agentfile-doctor: " +
      stripVTControlCharacters(message).replace(/[\x00-\x1f\x7f]/g, "?"),
  );
  process.exitCode = 2;
}
