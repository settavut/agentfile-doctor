import { readFileSync, statSync } from "node:fs";
import { resolve, relative, dirname, sep } from "node:path";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";
import { localPath, skip, type Source } from "./project.js";
import type { IgnoreMatcher } from "./ignore.js";

// References indicate possible extra reading. They do not imply automatic loading.
export function references(
  root: string,
  docs: Source[],
  matcher?: IgnoreMatcher,
) {
  const queue = docs.map((d) => ({ file: d.file, text: d.text, depth: 0 }));
  const seen = new Set(docs.map((d) => d.file));
  const files: {
    file: string;
    from: string;
    line: number;
    depth: number;
    estimatedTokens: number;
  }[] = [];
  let bytes = 0,
    limited = false;
  for (const doc of queue) {
    function follow(url: string, line: number) {
      let path: string;
      try {
        path = decodeURIComponent(url.split(/[?#]/, 1)[0]!);
      } catch {
        return;
      }
      if (
        !path.toLowerCase().endsWith(".md") ||
        /^(?:[a-z]+:|[~/\\])|[\0\\]/i.test(path) ||
        path.length > 1024
      )
        return;
      const full = resolve(root, dirname(doc.file), path);
      const file = relative(root, full).split(sep).join("/");
      if (
        seen.has(file) ||
        file.split("/").some((part) => skip.has(part)) ||
        matcher?.isIgnored(file, false)
      )
        return;
      seen.add(file);
      if (
        doc.depth >= 5 ||
        files.length >= 100 ||
        seen.size > docs.length + 2000
      ) {
        limited = true;
        return;
      }
      if (localPath(root, full) !== "ok") return;
      const stat = statSync(full);
      if (!stat.isFile()) return;
      if (stat.size > 1024 * 1024 || bytes + stat.size > 4 * 1024 * 1024) {
        limited = true;
        return;
      }
      const text = readFileSync(full, "utf8");
      bytes += stat.size;
      const depth = doc.depth + 1;
      files.push({
        file,
        from: doc.file,
        line,
        depth,
        estimatedTokens: Math.ceil(stat.size / 4),
      });
      queue.push({ file, text, depth });
    }
    function walk(node: Nodes) {
      const line = node.position?.start.line ?? 1;
      if (node.type === "link" || node.type === "definition") {
        follow(node.url, line);
        return;
      }
      if (node.type === "inlineCode" && /^[\w./-]+\.md$/i.test(node.value))
        follow(node.value, line);
      if (node.type === "text")
        for (const [i, row] of node.value.split("\n").entries()) {
          for (const match of row.matchAll(
            /(?:^|[\s("'“])@?((?:\.{1,2}\/)?[\w./-]+\.md)(?=$|[\s,;.!?)"'”])/gi,
          ))
            follow(match[1]!, line + i);
        }
      if ("children" in node) for (const child of node.children) walk(child);
    }
    walk(fromMarkdown(doc.text));
  }
  return { files, additionalTokens: Math.ceil(bytes / 4), limited };
}
