import { createHash, randomUUID } from "node:crypto";
import {
  lstatSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  unlinkSync,
} from "node:fs";
import { dirname, join, posix } from "node:path";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";
import { localPath } from "./project.js";
import { agents, type Agent } from "./context.js";

const destinations: Record<Agent, string> = {
  codex: "AGENTS.md",
  claude: "CLAUDE.md",
  gemini: "GEMINI.md",
  cursor: ".cursor/rules/agent-doctor.mdc",
  copilot: ".github/copilot-instructions.md",
};
function digest(body: string) {
  return createHash("sha256").update(body).digest("hex");
}
function managed(text: string) {
  const match = /\n<!-- agentfile-doctor sha256=([a-f0-9]{64}) -->\n$/.exec(
    text,
  );
  return !!match && match[1] === digest(text.slice(0, match.index));
}

// Preserve relative Markdown references when the generated file is nested.
function rebase(text: string, file: string) {
  const prefix = posix.relative(posix.dirname(file), ".");
  if (!prefix) return text;
  const insertions = new Set<number>();
  function visit(node: Nodes) {
    if (node.position) {
      const start = node.position.start.offset!;
      const source = text.slice(start, node.position.end.offset);
      if (
        (node.type === "link" ||
          node.type === "image" ||
          node.type === "definition") &&
        node.url &&
        !/^(?:[a-z][a-z0-9+.-]*:|[/?#~\\])/i.test(node.url)
      ) {
        const labelEnd =
          node.type === "link"
            ? (node.children.at(-1)?.position?.end.offset ?? start) - start
            : 0;
        const delimiter = source.indexOf(
          node.type === "definition" ? "]:" : "](",
          labelEnd,
        );
        const index =
          delimiter < 0 ? -1 : source.indexOf(node.url, delimiter + 2);
        if (index < 0)
          throw new Error(
            "Cannot safely rebase a Markdown destination. Use simple relative links.",
          );
        insertions.add(start + index);
      }
      if (node.type === "text")
        for (const match of source.matchAll(
          /(?:^|\s)@(?=(?:\.{1,2}\/)?[\w./-]+\.md\b)/gi,
        ))
          insertions.add(start + match.index! + match[0].length);
    }
    if ("children" in node) for (const child of node.children) visit(child);
  }
  visit(fromMarkdown(text));
  let result = "",
    start = 0;
  for (const offset of [...insertions].sort((a, b) => a - b)) {
    result += text.slice(start, offset) + prefix + "/";
    start = offset;
  }
  return result + text.slice(start);
}

function generate(text: string, file: string) {
  const body =
    (file === destinations.cursor ? "---\nalwaysApply: true\n---\n" : "") +
    rebase(text, file).trimEnd() +
    "\n";
  return body + `\n<!-- agentfile-doctor sha256=${digest(body)} -->\n`;
}

function read(root: string, file: string) {
  const path = join(root, file);
  const status = localPath(root, path);
  if (status === "missing") {
    let parent = dirname(path);
    while (parent !== root && localPath(root, parent) === "missing")
      parent = dirname(parent);
    if (!lstatSync(parent).isDirectory())
      throw new Error("Sync destination parent is not a directory.");
    return;
  }
  if (status !== "ok")
    throw new Error("Sync refuses symlinks or external paths.");
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 1024 * 1024 || stat.nlink !== 1)
    throw new Error("Sync requires regular, unlinked files of at most 1 MiB.");
  return readFileSync(path, "utf8");
}

export function sync(
  path: string,
  source: string,
  agent: Agent | undefined,
  write: boolean,
) {
  const root = realpathSync(path);
  if (!/^[\w.-]+\.md$/i.test(source))
    throw new Error(
      "Use a Markdown filename at the project root for --source.",
    );
  const text = read(root, source);
  if (!text?.trim() || managed(text))
    throw new Error(
      "Sync needs a non-empty, hand-written source file at the project root.",
    );
  const targets = (agent ? [agent] : agents).filter(
    (a) => destinations[a] !== source,
  );
  if (!targets.length) throw new Error("Source and target must differ.");
  const plans = targets.map((a) => {
    const file = destinations[a],
      before = read(root, file);
    const after = generate(text, file);
    if (Buffer.byteLength(after) > 1024 * 1024)
      throw new Error("Generated file exceeds 1 MiB.");
    const action =
      before === undefined
        ? "create"
        : before === after
          ? "unchanged"
          : managed(before)
            ? "update"
            : "blocked";
    return { file, before, after, action };
  });
  const blocked = plans.some((p) => p.action === "blocked");
  const written: string[] = [];
  if (write && !blocked) {
    for (const { file, action, before, after } of plans) {
      if (action === "unchanged") continue;
      const path = join(root, file);
      if (read(root, file) !== before)
        throw new Error(
          "Destination changed during sync. Retry with a fresh preview.",
        );
      mkdirSync(dirname(path), { recursive: true });
      if (action === "create") writeFileSync(path, after, { flag: "wx" });
      else {
        const temporary = path + "." + randomUUID() + ".tmp";
        writeFileSync(temporary, after, {
          flag: "wx",
          mode: lstatSync(path).mode & 0o777,
        });
        try {
          renameSync(temporary, path);
        } catch (e) {
          unlinkSync(temporary);
          throw e;
        }
      }
      written.push(file);
    }
  }
  return {
    source,
    blocked,
    written,
    plans: plans.map(({ file, action }) => ({ file, action })),
  };
}
