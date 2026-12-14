import { statSync } from "node:fs";
import type { CargoIndex } from "./cargo.js";
import { commandChecks } from "./commands.js";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";
import { dirname, resolve, posix } from "node:path";
import { localPath, type Add, type Project } from "./project.js";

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
      const { manifest, manager } = project.context(scope);
      check({ ...doc, scope }, value, line);
      const match =
        /^\s*(?:\$ +)?(?:rtk +)?(npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+([a-zA-Z0-9_][\w:.-]*)|(test|start|install|ci|add))(?=\s|$|[;&|])/.exec(
          value,
        );
      if (!match) return;
      const [, used, script, short] = match;
      const target =
        script ?? (short === "test" || short === "start" ? short : undefined);
      if (target && manifest?.scripts.has(target)) verified++;
      if (manager && used !== manager) {
        report(
          "package-manager",
          line,
          `Found ${used}. This project declares ${manager}.`,
          "warning",
        );
      } else if (!manager) {
        const other = firstCommand.get(scope);
        if (other && other.manager !== used && other.file !== file)
          report(
            "mixed-managers",
            line,
            `Found ${used} here and ${other.manager} in ${other.file}:${other.line}.`,
            "warning",
          );
        if (!other) firstCommand.set(scope, { manager: used!, file, line });
      }
      if (
        target &&
        manifest &&
        !manifest.scripts.has(target) &&
        !(short === "test" && used === "bun") &&
        !(short === "start" && used === "npm")
      ) {
        report(
          "missing-script",
          line,
          `Script "${target}" is missing from the nearest package.json.`,
        );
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
            const dest = /^cd ([a-zA-Z0-9_][\w/-]*)$/.exec(v.trim())?.[1];
            if (
              !dest ||
              localPath(
                project.root,
                resolve(project.root, directory, dest),
              ) !== "ok" ||
              !statSync(resolve(project.root, directory, dest)).isDirectory()
            )
              break;
            directory = posix.join(directory, dest);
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
