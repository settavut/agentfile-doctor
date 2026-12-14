import { parseArgs, stripVTControlCharacters } from "node:util";
import { agentName, inspect } from "./context.js";
import { sync } from "./sync.js";

function print(json: boolean, result: unknown, lines: string[]) {
  console.log(
    json
      ? JSON.stringify(result, null, 2)
      : lines
          .map((l) =>
            stripVTControlCharacters(l).replace(
              /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
              "?",
            ),
          )
          .join("\n"),
  );
}

function suggestions(result: ReturnType<typeof inspect>) {
  const items = result.duplicates
    .map((d) => ({
      file: d.file,
      line: d.line,
      bytes: d.bytes,
      suggestion: `Review the repeated instruction. Keep the original at ${d.original.file}:${d.original.line} if both scopes need the same rule.`,
    }))
    .sort((a, b) => b.bytes - a.bytes);
  for (const file of result.overBudget)
    items.push({
      file,
      line: 1,
      bytes: 0,
      suggestion: "Move task-specific guidance into a scoped guide.",
    });
  return items;
}

export function features(command: string, args: string[]) {
  if (command === "sync") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        agent: { type: "string" },
        source: { type: "string", default: "AGENTS.md" },
        write: { type: "boolean" },
        check: { type: "boolean" },
        json: { type: "boolean" },
      },
    });
    if (positionals.length > 1 || (values.write && values.check))
      throw new Error("Use sync [directory] with either --write or --check.");
    const agent =
      values.agent === undefined ? undefined : agentName(values.agent);
    const result = sync(
      positionals[0] ?? ".",
      values.source,
      agent,
      !!values.write,
    );
    const lines = [
      `Agent Doctor · sync from ${result.source} · ${values.write ? "write" : values.check ? "check" : "preview"}`,
      "",
    ];
    for (const plan of result.plans)
      lines.push(`${plan.action.padEnd(10)} ${plan.file}`);
    if (result.blocked)
      lines.push("Hand-written or edited file detected. Nothing was written.");
    else if (values.write)
      lines.push(
        `Wrote ${result.written.length} file${result.written.length === 1 ? "" : "s"}.`,
      );
    else if (!values.check) lines.push("Preview only. Use --write to apply.");
    print(!!values.json, result, lines);
    if (
      result.blocked ||
      (values.check && result.plans.some((p) => p.action !== "unchanged"))
    )
      process.exitCode = 1;
    return;
  }
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      agent: { type: "string", default: "codex" },
      deep: { type: "boolean" },
      target: { type: "string", default: "." },
      json: { type: "boolean" },
      strict: { type: "boolean" },
      "max-tokens": { type: "string" },
    },
  });
  const limit =
    values["max-tokens"] === undefined
      ? undefined
      : Number(values["max-tokens"]);
  if (
    positionals.length > 1 ||
    (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
  )
    throw new Error(
      "Use one directory and a positive integer for --max-tokens.",
    );
  const result = inspect(
    positionals[0] ?? ".",
    agentName(values.agent),
    values.target,
    limit,
    values.deep,
  );
  const lines = [
    `Agent Doctor · ${command} · ${result.agent} · ${result.target}`,
    "Project context estimate (local files only)",
    "",
  ];
  for (const doc of result.selected)
    lines.push(
      `  ${doc.file}   ~${doc.estimatedTokens} tokens   ${doc.reason}`,
    );
  for (const doc of result.skipped)
    lines.push(`  skipped  ${doc.file}   ${doc.reason}`);
  lines.push(
    "",
    `~${result.estimatedTokens} tokens  ·  ${result.duplicates.length} duplicate${result.duplicates.length === 1 ? "" : "s"}  ·  ~${result.estimatedSavings} tokens potentially removable (${result.savingsPercent}%)`,
  );
  if (result.references) {
    lines.push(
      `Additional reading · ~${result.references.additionalTokens} tokens${result.references.limited ? " (partial)" : ""}`,
    );
    for (const f of result.references.files)
      lines.push(
        `  ${f.file}   ~${f.estimatedTokens} tokens   via ${f.from}:${f.line}`,
      );
  }
  const recommendations =
    command === "optimize" ? suggestions(result) : undefined;
  if (!recommendations)
    for (const d of result.duplicates)
      lines.push(
        `  ${d.file}:${d.line} repeats ${d.original.file}:${d.original.line}.`,
      );
  if (command === "optimize") {
    lines.push(
      `After removing duplicates, the estimate is ~${result.optimizedTokens} tokens.`,
    );
    for (const item of recommendations ?? []) {
      const saving = item.bytes
        ? ` (~${Math.ceil(item.bytes / 4)} tokens)`
        : "";
      lines.push(`  ${item.file}:${item.line}${saving}  ${item.suggestion}`);
    }
  }
  for (const f of result.findings)
    lines.push(
      `${f.severity.toUpperCase()}  ${f.file}:${f.line}  ${f.rule}  ${f.message}`,
    );
  print(!!values.json, { ...result, recommendations }, lines);
  if (
    result.findings.some((f) => f.severity === "error" || values.strict) ||
    (values.strict && result.duplicates.length)
  )
    process.exitCode = 1;
}
