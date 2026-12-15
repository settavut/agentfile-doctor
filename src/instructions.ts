import { statSync } from "node:fs";
import type { CargoIndex } from "./cargo.js";
import { commandChecks } from "./commands.js";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";
import { dirname, relative, resolve, sep, posix } from "node:path";
import { localPath, managers, type Add, type Project } from "./project.js";

const builtinSubcommands = new Set([
  "add",
  "audit",
  "bin",
  "build",
  "cache",
  "ci",
  "config",
  "constraints",
  "create",
  "dedupe",
  "deploy",
  "dlx",
  "env",
  "exec",
  "fetch",
  "help",
  "i",
  "import",
  "info",
  "init",
  "install",
  "licenses",
  "link",
  "list",
  "login",
  "logout",
  "ls",
  "node",
  "outdated",
  "pack",
  "patch",
  "patch-commit",
  "plugin",
  "pm",
  "prune",
  "publish",
  "rebuild",
  "remove",
  "repl",
  "restart",
  "rm",
  "run",
  "run-script",
  "set",
  "setup",
  "stage",
  "start",
  "stop",
  "store",
  "test",
  "uninstall",
  "unlink",
  "up",
  "update",
  "upgrade",
  "version",
  "view",
  "whoami",
  "why",
  "workspace",
  "workspaces",
  "x",
]);

type ParsedPmCommand = {
  used: string;
  target?: string;
  short?: string;
  explicitRun: boolean;
  bare: boolean;
  dirFlag?: string;
  filterFlag?: string;
  multiWorkspace: boolean;
};

function parsePmCommand(value: string): ParsedPmCommand | undefined {
  const input = value
    .trim()
    .replace(/^(?:\$ +)?(?:rtk +)?/, "")
    .split(/&&|[;|]/, 1)[0]!
    .trim();
  if (!input) return;
  const tokens = input.split(/\s+/);
  const used = tokens[0];
  if (!used || !managers.includes(used)) return;

  let i = 1;
  let dirFlag: string | undefined;
  let filterFlag: string | undefined;
  let multiWorkspace = false;

  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (
      (tok === "-C" && (used === "pnpm" || used === "npm")) ||
      (tok === "--dir" && used === "pnpm") ||
      (tok === "--prefix" && used === "npm") ||
      (tok === "--cwd" && (used === "yarn" || used === "bun"))
    ) {
      dirFlag = tokens[i + 1];
      if (!dirFlag) return;
      i += 2;
      continue;
    }
    const dirEq =
      used === "pnpm"
        ? /^--dir=(.+)$/.exec(tok)
        : used === "npm"
          ? /^--prefix=(.+)$/.exec(tok)
          : used === "yarn" || used === "bun"
            ? /^--cwd=(.+)$/.exec(tok)
            : null;
    if (dirEq) {
      dirFlag = dirEq[1];
      i++;
      continue;
    }
    if (
      ((tok === "--filter" || tok === "-F") &&
        (used === "pnpm" || used === "bun")) ||
      ((tok === "-w" || tok === "--workspace") && used === "npm") ||
      (tok === "workspace" && used === "yarn")
    ) {
      filterFlag = tokens[i + 1];
      if (!filterFlag) return;
      i += 2;
      continue;
    }
    const filterEq =
      used === "pnpm" || used === "bun"
        ? /^(?:--filter|-F)=(.+)$/.exec(tok)
        : used === "npm"
          ? /^--workspace=(.+)$/.exec(tok)
          : null;
    if (filterEq) {
      filterFlag = filterEq[1];
      i++;
      continue;
    }
    if (
      ((tok === "-r" || tok === "--recursive") && used === "pnpm") ||
      ((tok === "--workspaces" || tok === "-ws") && used === "npm")
    ) {
      multiWorkspace = true;
      i++;
      continue;
    }
    if (
      ["-s", "--silent", "-q", "--quiet", "--if-present", "--no-bail"].includes(
        tok,
      )
    ) {
      i++;
      continue;
    }
    if (tok.startsWith("-")) return;
    break;
  }

  const sub = tokens[i];
  if (!sub) return;
  function scanTrailing(start: number) {
    for (let j = start; j < tokens.length; j++) {
      const tok = tokens[j]!;
      if (tok === "--") break;
      if (used === "npm" && (tok === "-w" || tok === "--workspace")) {
        filterFlag ??= tokens[++j];
      } else if (used === "npm" && tok.startsWith("--workspace=")) {
        filterFlag ??= tok.slice(12);
      } else if (used === "npm" && (tok === "--workspaces" || tok === "-ws")) {
        multiWorkspace = true;
      } else if (used === "npm" && tok === "--prefix") {
        dirFlag ??= tokens[++j];
      } else if (used === "npm" && tok.startsWith("--prefix=")) {
        dirFlag ??= tok.slice(9);
      }
    }
  }
  if (sub === "run" || sub === "run-script") {
    i++;
    while (
      i < tokens.length &&
      ["-s", "--silent", "--if-present"].includes(tokens[i]!)
    )
      i++;
    const script = tokens[i];
    if (!script || !/^[a-zA-Z0-9_][\w:.-]*$/.test(script)) return;
    scanTrailing(i + 1);
    return {
      used,
      target: script,
      explicitRun: true,
      bare: false,
      dirFlag,
      filterFlag,
      multiWorkspace,
    };
  }
  if (["test", "start", "install", "ci", "add"].includes(sub)) {
    scanTrailing(i + 1);
    return {
      used,
      target: sub === "test" || sub === "start" ? sub : undefined,
      short: sub,
      explicitRun: false,
      bare: false,
      dirFlag,
      filterFlag,
      multiWorkspace,
    };
  }
  if (
    (used === "pnpm" || used === "yarn" || used === "bun") &&
    /^[a-zA-Z0-9_][\w:.-]*$/.test(sub) &&
    (!builtinSubcommands.has(sub) || (sub === "build" && used !== "bun"))
  ) {
    return {
      used,
      target: sub,
      explicitRun: false,
      bare: true,
      dirFlag,
      filterFlag,
      multiWorkspace,
    };
  }
  return;
}

export function inspectInstructions(
  project: Project,
  add: Add,
  maxTokens: number,
  cargo: CargoIndex,
) {
  const firstCommand = new Map<
    string,
    { manager: string; file: string; line: number }
  >();
  const check = commandChecks(project.root, add, cargo, () => {
    verified++;
  });
  let bytes = 0;
  let verified = 0;
  for (const doc of project.docs) {
    const { file, text, scope } = doc;

    const size = Buffer.byteLength(text);
    bytes += size;
    const report = (
      rule: string,
      line: number,
      message: string,
      severity: "warning" | "error" = "error",
    ) => add({ file, line, rule, severity, message });
    if (!text.trim())
      report(
        "empty-instructions",
        1,
        "Add project-specific instructions.",
        "warning",
      );
    if (size > maxTokens * 4)
      report(
        "context-budget",
        1,
        `About ${Math.ceil(size / 4)} tokens. Budget is ${maxTokens} per file.`,
        "warning",
      );

    function checkLink(url: string, line: number) {
      const path = url.split(/[?#]/, 1)[0]!;
      if (!path || /^(?:[a-z][a-z0-9+.-]*:|\/|~|\\)/i.test(path)) return;
      let decoded: string;
      try {
        decoded = decodeURIComponent(path);
      } catch {
        report(
          "invalid-link",
          line,
          "Check URL encoding in the local reference.",
        );
        return;
      }
      if (decoded.includes("\0")) {
        report("invalid-link", line, "Invalid path in local reference.");
        return;
      }
      const status = localPath(
        project.root,
        resolve(project.root, dirname(file), decoded),
      );
      if (status === "ok") verified++;
      if (status === "missing")
        report(
          "missing-file",
          line,
          `Local reference ${JSON.stringify(decoded)} does not exist.`,
        );
      else if (status !== "ok")
        report(
          "unchecked-link",
          line,
          `Skipped ${status === "outside" ? "external path" : "symbolic link"} ${JSON.stringify(decoded)}.`,
          "warning",
        );
    }
    function command(value: string, line: number, scope = doc.scope) {
      check({ ...doc, scope }, value, line);
      const parsed = parsePmCommand(value);
      if (!parsed) return;
      const { used, target, short, explicitRun, bare, dirFlag, filterFlag } =
        parsed;
      let multiWorkspace = parsed.multiWorkspace;

      let effectiveScope = scope;
      if (dirFlag !== undefined) {
        if (
          !dirFlag ||
          dirFlag.includes("\0") ||
          /^(?:\/|~|\\|[a-zA-Z]:)/.test(dirFlag)
        )
          return;
        const absDir = resolve(project.root, scope, dirFlag);
        const status = localPath(project.root, absDir);
        if (status === "missing") {
          report(
            "missing-command-path",
            line,
            `Package directory "${dirFlag}" is missing relative to ${scope}.`,
            "warning",
          );
          return;
        }
        if (status !== "ok" || !statSync(absDir).isDirectory()) return;
        effectiveScope =
          relative(project.root, absDir).split(sep).join("/") || ".";
      } else if (filterFlag !== undefined) {
        if (/[*?[{!^]|\.\.\./.test(filterFlag)) {
          multiWorkspace = true;
        } else {
          const selected = project.packageBySelector(filterFlag);
          if (selected) effectiveScope = selected.dir;
          else multiWorkspace = true;
        }
      }

      const { manifest, manifestDir, manager, ancestors } =
        project.context(effectiveScope);

      if (bare && target && !target.includes(":")) {
        const knownAnywhere =
          Boolean(manifest?.scripts.has(target)) ||
          ancestors.some((a) => a.manifest.scripts.has(target)) ||
          (multiWorkspace && project.hasAnyScript(target));
        if (!knownAnywhere) return;
      }

      if (manager && used !== manager) {
        report(
          "package-manager",
          line,
          `Found ${used}. This project declares ${manager}.`,
          "warning",
        );
      } else if (!manager) {
        const other = firstCommand.get(effectiveScope);
        if (other && other.manager !== used && other.file !== file)
          report(
            "mixed-managers",
            line,
            `Found ${used} here and ${other.manager} in ${other.file}:${other.line}.`,
            "warning",
          );
        if (!other)
          firstCommand.set(effectiveScope, { manager: used, file, line });
      }

      if (!target) return;
      if (multiWorkspace) {
        if (project.hasAnyScript(target)) verified++;
        return;
      }
      if (manifest?.scripts.has(target)) {
        verified++;
        return;
      }
      if (
        manifest &&
        !(short === "test" && used === "bun") &&
        !(short === "start" && used === "npm")
      ) {
        const ancestor = ancestors.find(
          (a) =>
            a.manifest.scripts.has(target) &&
            (a.isWorkspaceRoot ||
              !a.manifest.manager ||
              a.manifest.manager === used),
        );
        if (ancestor) {
          const nearestFile =
            !manifestDir || manifestDir === "."
              ? "package.json"
              : `${manifestDir}/package.json`;
          const ancestorFile =
            ancestor.dir === "."
              ? "package.json"
              : `${ancestor.dir}/package.json`;
          const hint =
            ancestor.dir === "." ? "the repository root" : ancestor.dir;
          report(
            "ancestor-script",
            line,
            `Script "${target}" is not in ${nearestFile}, but is defined in ${ancestorFile}. Run from ${hint} or pass an explicit directory flag.`,
            "warning",
          );
          return;
        }
        if (explicitRun || short || target.includes(":")) {
          report(
            "missing-script",
            line,
            `Script "${target}" is missing from the nearest package.json.`,
          );
        }
      }
    }
    function walk(node: Nodes) {
      const line = node.position?.start.line ?? 1;
      if (
        node.type === "link" ||
        node.type === "image" ||
        node.type === "definition"
      )
        checkLink(node.url, line);
      if (node.type === "inlineCode") command(node.value, line);
      if (
        node.type === "code" &&
        (!node.lang ||
          ["bash", "shell", "sh", "zsh", "console"].includes(node.lang))
      ) {
        const offset = node.position?.start.offset ?? 0;
        const fenced = /^(?:```|~~~)/.test(text.slice(offset));
        let directory = scope;
        for (const [i, v] of node.value.split("\n").entries()) {
          if (/^\s*(?:\$ +)?(?:cd|pushd)\s/.test(v)) {
            const dest =
              /^(?:\$ +)?cd ((?:\.\.(?:\/(?:\.\.|[a-zA-Z0-9_][\w.-]*))*|[a-zA-Z0-9_][\w./-]*))$/.exec(
                v.trim(),
              )?.[1];
            const nextAbs = dest
              ? resolve(project.root, directory, dest)
              : undefined;
            if (
              !dest ||
              !nextAbs ||
              localPath(project.root, nextAbs) !== "ok" ||
              !statSync(nextAbs).isDirectory()
            )
              break;
            directory =
              relative(project.root, nextAbs).split(sep).join("/") || ".";
            continue;
          }
          command(v, line + (fenced ? 1 : 0) + i, directory);
        }
      }
      if (node.type === "text") {
        for (const [i, v] of node.value.split("\n").entries()) {
          for (const m of v.matchAll(
            /(?:^|\s)@((?:\.{1,2}\/)?[\w./-]+\.md)(?=$|[\s,;.!?)])/gi,
          ))
            checkLink(m[1]!, line + i);
        }
      }
      if ("children" in node) for (const child of node.children) walk(child);
    }
    walk(fromMarkdown(text));
  }
  return { estimatedTokens: Math.ceil(bytes / 4), verified };
}
