import { readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { minimatch } from "minimatch";
import { localPath } from "./project.js";

type Rule = {
  base: string;
  pattern: string;
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
};

const matchOptions = {
  dot: true,
  noext: true,
  nobrace: true,
  nonegate: true,
};

function parseGitignoreLine(raw: string, base: string): Rule | undefined {
  let line = raw.replace(/\r$/, "");
  if (!line || line.startsWith("#")) return;
  // Strip unescaped trailing spaces.
  let end = line.length;
  while (end > 0 && line[end - 1] === " ") {
    let slashes = 0;
    for (let i = end - 2; i >= 0 && line[i] === "\\"; i--) slashes++;
    if (slashes % 2 === 1) break;
    end--;
  }
  line = line.slice(0, end);
  if (!line) return;

  let negated = false;
  if (line.startsWith("!")) {
    negated = true;
    line = line.slice(1);
  } else if (line.startsWith("\\#") || line.startsWith("\\!")) {
    line = line.slice(1);
  }
  line = line.replace(/\\ /g, " ");
  if (!line || line.length > 512) return;

  let dirOnly = false;
  if (line.endsWith("/")) {
    dirOnly = true;
    line = line.replace(/\/+$/, "");
  }
  if (!line) return;

  let anchored = false;
  if (line.startsWith("/")) {
    anchored = true;
    line = line.replace(/^\/+/, "");
  } else if (line.includes("/")) {
    anchored = true;
  }
  if (!line) return;

  return { base, pattern: line, negated, dirOnly, anchored };
}

function parseConfigPattern(raw: string): Rule | undefined {
  let pattern = raw.trim().replace(/\\/g, "/");
  if (!pattern || pattern.length > 512) return;
  let dirOnly = false;
  if (pattern.endsWith("/")) {
    dirOnly = true;
    pattern = pattern.replace(/\/+$/, "");
  }
  if (pattern.startsWith("./")) pattern = pattern.slice(2);
  if (pattern.startsWith("/")) pattern = pattern.replace(/^\/+/, "");
  if (!pattern) return;
  return {
    base: ".",
    pattern,
    negated: false,
    dirOnly,
    anchored: pattern.includes("/"),
  };
}

function matchesRule(rule: Rule, file: string, isDir: boolean): boolean {
  let rel: string;
  if (rule.base === ".") {
    rel = file;
  } else if (file.startsWith(rule.base + "/")) {
    rel = file.slice(rule.base.length + 1);
  } else {
    return false;
  }
  if (!rel) return false;
  if (rule.dirOnly && !isDir) return false;
  if (isDir && rule.pattern.endsWith("/**")) {
    const prefix = rule.pattern.slice(0, -3);
    if (prefix && minimatch(rel, prefix, matchOptions)) return true;
  }
  if (rule.anchored) {
    return minimatch(rel, rule.pattern, matchOptions);
  }
  const baseName = posix.basename(rel);
  return (
    minimatch(baseName, rule.pattern, matchOptions) ||
    minimatch(rel, rule.pattern, matchOptions)
  );
}

export class IgnoreMatcher {
  private readonly gitRules: Rule[] = [];
  private readonly configRules: Rule[] = [];
  private readonly loadedDirs = new Set<string>();
  private readonly root: string;
  private readonly respectGitignore: boolean;

  constructor(
    root: string,
    options: { ignore?: string[]; respectGitignore?: boolean } = {},
  ) {
    this.root = root;
    this.respectGitignore = options.respectGitignore ?? true;
    for (const pattern of options.ignore ?? []) {
      const rule = parseConfigPattern(pattern);
      if (rule) this.configRules.push(rule);
    }
    this.loadDirectory(".");
  }

  loadDirectory(directory: string) {
    if (!this.respectGitignore || this.loadedDirs.has(directory)) return;
    this.loadedDirs.add(directory);
    const relFile =
      directory === "." ? ".gitignore" : directory + "/.gitignore";
    const abs = join(this.root, relFile);
    if (localPath(this.root, abs) !== "ok") return;
    let stat;
    try {
      stat = statSync(abs);
    } catch {
      return;
    }
    if (!stat.isFile() || stat.size > 1024 * 1024) return;
    const text = readFileSync(abs, "utf8").replace(/^\uFEFF/, "");
    for (const line of text.split("\n")) {
      const rule = parseGitignoreLine(line, directory);
      if (rule) this.gitRules.push(rule);
    }
  }

  private isSingleIgnored(file: string, isDir: boolean): boolean {
    for (const rule of this.configRules) {
      if (matchesRule(rule, file, isDir)) return true;
    }
    if (!this.respectGitignore || !this.gitRules.length) return false;
    let ignored = false;
    for (const rule of this.gitRules) {
      if (matchesRule(rule, file, isDir)) ignored = !rule.negated;
    }
    return ignored;
  }

  isIgnored(file: string, isDir: boolean): boolean {
    const clean = file.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!clean || clean === ".") return false;
    const parts = clean.split("/");
    let current = "";
    for (let i = 0; i < parts.length; i++) {
      current = i === 0 ? parts[0]! : current + "/" + parts[i]!;
      const partIsDir = i < parts.length - 1 ? true : isDir;
      if (i > 0) this.loadDirectory(parts.slice(0, i).join("/"));
      if (this.isSingleIgnored(current, partIsDir)) return true;
    }
    return false;
  }
}
