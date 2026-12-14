import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { tmpdir } from "node:os";
import { audit } from "../dist/audit.js";

// Probe a directory containing only the guide. Recheck each candidate
// against the pinned Git tree before counting it as absent.
export function measure(text, loadTree) {
  if (!text.trim()) return { status: "empty" };
  const dir = mkdtempSync(join(tmpdir(), "agent-doctor-benchmark-"));
  try {
    writeFileSync(join(dir, "AGENTS.md"), text, { flag: "wx" });
    const { findings, estimatedTokens } = audit(dir);
    const candidates = findings
      .filter((f) => f.rule === "missing-file")
      .map((f) => {
        const match = /^Local reference (".*") does not exist\.$/s.exec(
          f.message,
        );
        if (!match) throw Error("Unrecognized missing-file diagnostic");
        return {
          target: posix.normalize(JSON.parse(match[1])).replace(/\/$/, ""),
          line: f.line,
        };
      });
    const metrics = {
      status: "guide",
      estimatedTokens,
      checked: 0,
      skipped: 0,
      missingLines: [],
    };
    if (!candidates.length) return metrics;
    const tree = loadTree(candidates.map((c) => c.target));
    const modes = new Map(tree.map((e) => [e.path, e.mode]));
    for (const { target, line } of candidates) {
      const parts = target.split("/");
      if (
        target.includes("\\") ||
        parts.some((_, i) =>
          ["120000", "160000"].includes(
            modes.get(parts.slice(0, i + 1).join("/")),
          ),
        )
      ) {
        metrics.skipped++;
        continue;
      }
      metrics.checked++;
      if (!modes.has(target)) metrics.missingLines.push(line);
    }
    return metrics;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
