import { references } from "./deep.js";
import { cargoIndex } from "./cargo.js";
import { applyRules, loadConfig } from "./config.js";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, posix, relative, resolve, sep } from "node:path";
import { minimatch } from "minimatch";
import { parse } from "yaml";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";
import {
  inventory,
  isObject,
  localPath,
  type Finding,
  type Source,
} from "./project.js";
import { analyze } from "./analysis.js";
import { inspectInstructions } from "./instructions.js";

export const agents = [
  "codex",
  "claude",
  "gemini",
  "cursor",
  "copilot",
] as const;
export type Agent = (typeof agents)[number];
export function agentName(name: string): Agent {
  const agent = agents.find((a) => a === name);
  if (!agent) throw new Error("Choose --agent " + agents.join(", ") + ".");
  return agent;
}

function relativeName(root: string, name: string) {
  return relative(root, name).split(sep).join("/") || ".";
}

function scopedRule(
  doc: Source,
  agent: Agent,
  target: string,
  isFile: boolean,
) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(doc.text);
  try {
    const meta: unknown = header
      ? parse(header[1]!, { logLevel: "silent", maxAliasCount: 0 })
      : {};
    if (!isObject(meta)) return "invalid frontmatter";
    if (agent === "cursor" && meta.alwaysApply === true) return;
    const raw =
      agent === "cursor"
        ? meta.globs
        : agent === "claude"
          ? meta.paths
          : meta.applyTo;
    if (raw === undefined && agent === "claude") return;
    if (!raw) return "manual or conditional rule";
    if (!isFile) return "requires a file target";
    const values = Array.isArray(raw)
      ? raw
      : typeof raw === "string"
        ? raw.split(/,(?![^{}]*\})/)
        : [];
    const path = posix.relative(doc.scope, target);
    if (
      values.some(
        (p) =>
          typeof p === "string" &&
          p.length <= 512 &&
          minimatch(path, p.trim(), { dot: true, noext: true, nonegate: true }),
      )
    )
      return;
    return "path does not match";
  } catch {
    return "invalid frontmatter or glob";
  }
}

function imports(text: string) {
  const refs: { path: string; line: number }[] = [];
  function walk(node: Nodes) {
    if (node.type === "text")
      for (const [i, row] of node.value.split("\n").entries()) {
        for (const m of row.matchAll(
          /(?:^|\s)@((?:\.{1,2}\/)?[\w./-]+\.md)(?=$|[\s,;.!?)])/gi,
        ))
          refs.push({
            path: m[1]!,
            line: (node.position?.start.line ?? 1) + i,
          });
      }
    if ("children" in node) for (const child of node.children) walk(child);
  }
  walk(fromMarkdown(text));
  return refs;
}

export function inspect(
  root: string,
  agent: Agent,
  target: string,
  maxTokens?: number,
  deep = false,
) {
  const resolvedRoot = realpathSync(root);
  if (!statSync(resolvedRoot).isDirectory())
    throw new Error("Pass a project directory.");
  const rawFindings: Finding[] = [];
  const add = (f: Finding) => {
    rawFindings.push(f);
  };
  const config = loadConfig(resolvedRoot, add);
  const budget = maxTokens ?? config.maxTokens ?? 8000;
  const inventoryFindings: Finding[] = [];
  const project = inventory(resolvedRoot, (f) => inventoryFindings.push(f), {
    ignore: config.ignore,
    respectGitignore: config.respectGitignore,
  });
  const absolute = resolve(project.root, target);
  if (localPath(project.root, absolute) !== "ok")
    throw new Error(
      "Choose an existing --target inside the project without symlinks.",
    );
  const fileTarget = statSync(absolute).isFile();
  const name = relativeName(project.root, absolute);
  const dir = fileTarget ? posix.dirname(name) : name;
  const ancestors = ["."];
  if (dir !== ".")
    for (const part of dir.split("/"))
      ancestors.push(posix.join(ancestors.at(-1)!, part));
  // A broken sibling package should not fail inspection of a different service.
  for (const issue of inventoryFindings) {
    if (ancestors.includes(posix.dirname(issue.file))) add(issue);
  }
  const docs: Source[] = [];
  const selected: {
    file: string;
    reason: string;
    estimatedTokens: number;
    bytes: number;
  }[] = [];
  const skipped: { file: string; reason: string }[] = [];
  const included = new Set<string>();
  let remaining = agent === "codex" ? 32768 : Infinity;
  function include(doc: Source, reason: string, depth = 0) {
    if (included.has(doc.file)) return;
    if (!doc.text.trim() || remaining === 0) {
      skipped.push({
        file: doc.file,
        reason: remaining === 0 ? "Codex byte limit" : "empty file",
      });
      return;
    }
    included.add(doc.file);
    const raw = Buffer.from(doc.text);
    if (raw.length > remaining) {
      let end = remaining;
      while (end > 0 && (raw[end]! & 192) === 128) end--;
      doc = { ...doc, text: raw.subarray(0, end).toString() };
      reason += " (truncated)";
      remaining = 0;
    } else remaining -= raw.length;
    const bytes = Buffer.byteLength(doc.text);
    selected.push({
      file: doc.file,
      reason,
      bytes,
      estimatedTokens: Math.ceil(bytes / 4),
    });
    docs.push(doc);
    if (agent !== "claude" && agent !== "gemini") return;
    for (const ref of imports(doc.text)) {
      const src = resolve(project.root, dirname(doc.file), ref.path);
      if (localPath(project.root, src) !== "ok") continue;
      const file = relativeName(project.root, src);
      if (included.has(file)) continue;
      const stat = statSync(src);
      if (
        depth >= 5 ||
        !stat.isFile() ||
        stat.size > 1024 * 1024 ||
        included.size >= 100
      ) {
        skipped.push({ file, reason: "import limit or unsupported file" });
        continue;
      }
      include(
        { file, text: readFileSync(src, "utf8"), scope: doc.scope },
        `import from ${doc.file}:${ref.line}`,
        depth + 1,
      );
    }
  }
  const byPath = new Map(project.docs.map((d) => [d.file, d]));
  const nearest = ancestors
    .map((a) => posix.join(a, "AGENTS.md"))
    .filter((p) => byPath.get(p)?.text.trim())
    .at(-1);
  const claudeNames = ["CLAUDE.md", "CLAUDE.local.md", ".claude/CLAUDE.md"];
  const claudeNative = ancestors.some((scope) =>
    claudeNames.some((file) => byPath.has(posix.join(scope, file))),
  );
  for (const scope of ancestors) {
    const current = project.docs.filter((d) => d.scope === scope);
    const override = byPath
      .get(posix.join(scope, "AGENTS.override.md"))
      ?.text.trim();
    for (const doc of current) {
      const file = posix.relative(scope, doc.file);
      let reason: string | undefined;
      if (agent === "codex") {
        if (file === "AGENTS.md" && override)
          reason = "shadowed by AGENTS.override.md";
        else if (file !== "AGENTS.md" && file !== "AGENTS.override.md")
          continue;
      } else if (agent === "gemini") {
        if (file !== "GEMINI.md") continue;
      } else if (agent === "claude") {
        if (file.startsWith(".claude/rules/"))
          reason = scopedRule(doc, agent, name, fileTarget);
        else if (file === "AGENTS.md") {
          if (claudeNative) reason = "Claude instructions take precedence";
        } else if (!claudeNames.includes(file)) continue;
      } else if (agent === "cursor") {
        if (file.startsWith(".cursor/rules/"))
          reason = file.endsWith(".mdc")
            ? scopedRule(doc, agent, name, fileTarget)
            : "requires .mdc";
        else if (file !== "AGENTS.md" && file !== ".cursorrules") continue;
      } else {
        if (file === "AGENTS.md") {
          if (doc.file !== nearest) reason = "nearer AGENTS.md";
        } else if (file.startsWith(".github/instructions/"))
          reason = scopedRule(doc, agent, name, fileTarget);
        else if (file !== ".github/copilot-instructions.md") continue;
      }
      if (reason) skipped.push({ file: doc.file, reason });
      else include(doc, scope === "." ? "project root" : `scope ${scope}`);
    }
  }
  if (!docs.length)
    add({
      file: ".",
      line: 1,
      severity: "warning",
      rule: "empty-context",
      message: "No matching project instructions for this profile and target.",
    });
  const { estimatedTokens } = inspectInstructions(
    { ...project, docs },
    add,
    budget,
    cargoIndex(project, (f) => {
      if (ancestors.includes(posix.dirname(f.file))) add(f);
    }),
  );
  const optimization = analyze(docs, add, true);
  if (
    agent === "codex" &&
    (selected.some((s) => s.reason.endsWith("(truncated)")) ||
      skipped.some((s) => s.reason === "Codex byte limit"))
  )
    add({
      file: ".",
      line: 1,
      severity: "warning",
      rule: "context-truncated",
      message:
        "Codex project instructions exceed the default 32 KiB limit. Move details into scoped guides.",
    });
  const findings = applyRules(rawFindings, config.rules);
  return {
    agent,
    target: name,
    references: deep
      ? references(project.root, docs, project.matcher)
      : undefined,
    selected,
    skipped: skipped.filter((s) => !included.has(s.file)),
    estimatedTokens,
    optimizedTokens: estimatedTokens - optimization.estimatedSavings,
    overBudget: selected
      .filter((d) => d.estimatedTokens > budget)
      .map((d) => d.file),
    ...optimization,
    findings,
  };
}
