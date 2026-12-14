import { starter, stack } from "./generate.js";
import { cargoIndex } from "./cargo.js";
import { references } from "./deep.js";
import { analyze } from "./analysis.js";
import { applyRules, loadConfig } from "./config.js";
import { realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inventory, type Finding } from "./project.js";
import { inspectInstructions } from "./instructions.js";
import { inspectServers } from "./mcp.js";

export function audit(
  path: string,
  options: { fix?: boolean; maxTokens?: number; deep?: boolean } = {},
) {
  const root = realpathSync(path);
  if (!statSync(root).isDirectory())
    throw new Error("Pass a project directory.");
  const rawFindings: Finding[] = [];
  const add = (finding: Finding) => {
    rawFindings.push(finding);
  };
  const config = loadConfig(root, add);
  const project = inventory(root, add, {
    ignore: config.ignore,
    respectGitignore: config.respectGitignore,
  });
  const cargo = cargoIndex(project, add);
  const created: string[] = [];
  if (!project.docs.length) {
    if (options.fix && !rawFindings.length) {
      const text = starter(project, cargo);
      writeFileSync(join(project.root, "AGENTS.md"), text, { flag: "wx" });
      project.docs.push({ file: "AGENTS.md", text, scope: "." });
      created.push("AGENTS.md");
    } else {
      add({
        file: ".",
        line: 1,
        severity: "error",
        rule: "no-instructions",
        message: "No instruction files found. Add AGENTS.md or run with --fix.",
      });
    }
  }
  const maxTokens = options.maxTokens ?? config.maxTokens ?? 8000;
  const { estimatedTokens, verified } = inspectInstructions(
    project,
    add,
    maxTokens,
    cargo,
  );
  analyze(project.docs, add, false);
  const servers = inspectServers(project.mcp, add);
  const findings = applyRules(rawFindings, config.rules);
  findings.sort((a, b) =>
    a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1,
  );
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.length - errors;
  const usable = project.docs.filter((d) => d.text.trim());
  const rootGuide = usable.some(
    (d) => d.scope === "." && !/(?:rules|instructions)\//.test(d.file),
  );
  const ceiling = !rootGuide ? 70 : !verified ? 80 : 100;
  return {
    score: usable.length
      ? Math.min(ceiling, Math.max(0, 100 - 15 * errors - 5 * warnings))
      : null,
    coverage: { rootGuide, verified, ceiling: usable.length ? ceiling : null },
    stack: stack(project),
    cargo: cargo.summary,
    references: options.deep
      ? references(project.root, project.docs, project.matcher)
      : undefined,
    errors,
    warnings,
    estimatedTokens,
    servers,
    instructions: project.docs.map((d) => d.file),
    configurations: project.mcp.map((d) => d.file),
    created,
    findings,
  };
}
export type Report = ReturnType<typeof audit>;
