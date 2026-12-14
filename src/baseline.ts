import { readFileSync } from "node:fs";
import { isObject, type Finding } from "./project.js";

function validFinding(value: unknown): value is Finding {
  return (
    isObject(value) &&
    (value.severity === "error" || value.severity === "warning") &&
    typeof value.rule === "string" &&
    typeof value.file === "string" &&
    typeof value.line === "number" &&
    Number.isSafeInteger(value.line) &&
    value.line > 0 &&
    typeof value.message === "string"
  );
}

export function loadBaseline(path: string): Finding[] {
  const text = readFileSync(path, "utf8");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      "Invalid baseline JSON. Use --save-baseline to create a report.",
    );
  }
  if (
    !isObject(data) ||
    !Array.isArray(data.findings) ||
    !data.findings.every(validFinding) ||
    data.errors !==
      data.findings.filter((f) => f.severity === "error").length ||
    data.warnings !==
      data.findings.filter((f) => f.severity === "warning").length
  ) {
    throw new Error(
      "Expected an Agent Doctor baseline with matching error and warning counts.",
    );
  }
  return data.findings;
}

// A finding can move when someone edits a heading. Ignore both its own line
// number and the secondary location in cross-file diagnostics.
function identity(f: Finding) {
  const message =
    f.rule === "instruction-conflict" ||
    f.rule === "mcp-drift" ||
    f.rule === "mixed-managers"
      ? f.message.replace(/:\d+\.(?= Compare the two definitions\.$|$)/, ".")
      : f.message;
  return JSON.stringify([f.file, f.rule, f.severity, message]);
}

export function compare(previous: Finding[], current: Finding[]) {
  const remaining = new Map<string, number>();
  for (const finding of previous) {
    const key = identity(finding);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  const newFindings = current.filter((finding) => {
    const key = identity(finding);
    const count = remaining.get(key) ?? 0;
    if (!count) return true;
    remaining.set(key, count - 1);
    return false;
  });
  const existing = current.length - newFindings.length;
  return { existing, resolved: previous.length - existing, newFindings };
}
export type Comparison = ReturnType<typeof compare>;
