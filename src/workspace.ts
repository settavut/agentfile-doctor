import { readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { audit, type Report } from "./audit.js";
import { skip, instructions } from "./project.js";
import { htmlReport } from "./html.js";

export type Row = { name: string; report: Report };
export function scanWorkspace(
  paths: string[],
  deep: boolean,
  maxTokens?: number,
) {
  const found = new Map<string, string>();
  function visit(dir: string, base: string, depth: number): boolean {
    const entries = readdirSync(dir, { withFileTypes: true });
    const strong = entries.some(
      (e) =>
        (e.name === ".git" && (e.isDirectory() || e.isFile())) ||
        (e.isFile() &&
          (instructions.has(e.name) ||
            [
              ".agentdoctor.json",
              "Cargo.toml",
              "package.json",
              "composer.json",
              "go.mod",
              "pyproject.toml",
              "setup.py",
              "requirements.txt",
              "Makefile",
              "makefile",
              "GNUmakefile",
              "Dockerfile",
              "compose.yml",
              "compose.yaml",
              "docker-compose.yml",
              "docker-compose.yaml",
              "artisan",
              "pytest.ini",
              ".mcp.json",
            ].includes(e.name))),
    );
    if (strong) {
      if (!found.has(dir))
        found.set(
          dir,
          relative(base, dir).split(sep).join("/") || basename(dir),
        );
      return true;
    }
    let childFound = false;
    if (depth < 4) {
      for (const e of entries)
        if (e.isDirectory() && !e.name.startsWith(".") && !skip.has(e.name))
          if (visit(join(dir, e.name), base, depth + 1)) childFound = true;
    }
    if (
      !childFound &&
      entries.some((e) => e.isFile() && e.name.endsWith(".py"))
    ) {
      if (!found.has(dir))
        found.set(
          dir,
          relative(base, dir).split(sep).join("/") || basename(dir),
        );
      return true;
    }
    return childFound;
  }
  for (const p of paths) {
    const root = realpathSync(p);
    if (!statSync(root).isDirectory())
      throw new Error("Pass workspace directories.");
    visit(root, root, 0);
  }
  if (!found.size)
    throw new Error("No projects found within four directory levels.");
  const rows: Row[] = [];
  for (const [path, name] of found) {
    rows.push({ name, report: audit(path, { deep, maxTokens }) });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export function workspace(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      deep: { type: "boolean" },
      json: { type: "boolean" },
      html: { type: "string" },
      strict: { type: "boolean" },
      "max-tokens": { type: "string" },
    },
  });
  const limit =
    values["max-tokens"] === undefined
      ? undefined
      : Number(values["max-tokens"]);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw new Error("Invalid token limit.");
  if (values.html !== undefined && !/\.html?$/i.test(values.html))
    throw new Error("Choose a new .html file.");
  const projects = scanWorkspace(
    positionals.length ? positionals : ["."],
    !!values.deep,
    limit,
  );
  const unscored = projects.filter((p) => p.report.score === null).length;
  const errors = projects.reduce((n, p) => n + p.report.errors, 0);
  const warnings = projects.reduce((n, p) => n + p.report.warnings, 0);
  const summary = { total: projects.length, unscored, errors, warnings };
  if (values.html)
    writeFileSync(values.html, htmlReport(projects), {
      flag: "wx",
      mode: 0o600,
    });
  if (values.json) console.log(JSON.stringify({ summary, projects }, null, 2));
  else {
    console.log(
      `Agent Doctor · ${projects.length} project${projects.length === 1 ? "" : "s"} · ${unscored} unscored · ${errors} errors · ${warnings} warnings\n`,
    );
    for (const { name, report: r } of projects) {
      const safe = stripVTControlCharacters(name).replace(
        /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
        "?",
      );
      const extra = r.references
        ? ` + ~${r.references.additionalTokens} optional${r.references.limited ? " (partial)" : ""}`
        : "";
      console.log(
        `${String(r.score ?? "—").padStart(3)}  ${safe}  ·  ${r.stack.join(", ") || "Unknown stack"}  ·  ~${r.estimatedTokens} tokens${extra}`,
      );
      for (const f of r.findings)
        console.log(
          `     ${f.severity}  ${f.rule}  ${JSON.stringify(f.file)}:${f.line}`,
        );
    }
    if (values.html) console.log("\nSaved the local HTML report.");
  }
  if (errors || (values.strict && warnings)) process.exitCode = 1;
}
