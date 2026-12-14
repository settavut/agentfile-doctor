import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";
import type { Add, Source } from "./project.js";

type Location = { file: string; line: number };
type Duplicate = Location & { original: Location; bytes: number };
type Directive = Location & { positive: boolean };

function directive(value: string) {
  const text = value
    .replace(/[`*]/g, "")
    .toLowerCase()
    .replace(/[.!]$/, "")
    .trim();
  const match =
    /^(?:(?:you|agents?) )?(always|must not|must|never|do not|don't|avoid|use|run|prefer) (.+)$/.exec(
      text,
    );
  if (!match) return;
  const verb = match[1]!;
  const action =
    (["use", "run", "prefer"].includes(verb) ? verb + " " : "") + match[2];
  const positive = !["must not", "never", "do not", "don't", "avoid"].includes(
    verb,
  );
  const pm =
    /^(?:use|prefer) (npm|pnpm|yarn|bun)(?: (?:as (?:the )?package manager|for (?:dependencies|package management)))?$/.exec(
      action,
    );
  return { action, positive, manager: positive ? pm?.[1] : undefined };
}

// Inspect prose only. Shell examples, headings and HTML comments are not policies.
export function analyze(docs: Source[], add: Add, selectedContext: boolean) {
  const policies = new Map<string, Directive>();
  const managers = new Map<string, Location & { manager: string }>();
  const seen = new Map<string, Location>();
  const duplicates: Duplicate[] = [];
  for (const { file, text, scope } of docs) {
    const group = selectedContext ? "." : scope;
    const conditional =
      /\/?(?:\.claude\/rules|\.cursor\/rules|\.github\/instructions)\//.test(
        file,
      );
    const policyScope =
      !selectedContext && (conditional || file.endsWith("AGENTS.override.md"))
        ? file
        : group;
    function visit(node: Nodes) {
      if (node.type === "paragraph" && node.position) {
        const raw = text.slice(
          node.position.start.offset,
          node.position.end.offset,
        );
        for (const [index, lineText] of raw.split(/\r?\n/).entries()) {
          const normalized = lineText.trim().replace(/\s+/g, " ");
          if (!normalized || normalized.length > 4096) continue;
          const here = { file, line: node.position.start.line + index };
          const item = directive(normalized);
          if (normalized.length >= 24 || item) {
            const key = JSON.stringify([
              selectedContext ? "" : file,
              normalized,
            ]);
            const original = seen.get(key);
            if (original) {
              duplicates.push({
                ...here,
                original,
                bytes: Buffer.byteLength(lineText.trim()),
              });
              continue;
            }
            seen.set(key, here);
          }
          if (!item) continue;
          const key = JSON.stringify([policyScope, item.action]);
          const other = policies.get(key);
          const pm = managers.get(policyScope);
          let conflict: Location | undefined;
          let message: string | undefined;
          if (other && other.positive !== item.positive) {
            conflict = other;
            const topic =
              item.action.length > 80
                ? item.action.slice(0, 77) + "..."
                : item.action;
            message = `Potentially conflicting directions for ${JSON.stringify(topic)}. Compare with ${conflict.file}:${conflict.line}.`;
          } else if (item.manager && pm && pm.manager !== item.manager) {
            conflict = pm;
            message = `Potentially conflicting package manager directions (${pm.manager} vs ${item.manager}). Compare with ${conflict.file}:${conflict.line}.`;
          }
          if (conflict && message) {
            add({
              ...here,
              severity: "warning",
              rule: "instruction-conflict",
              message,
            });
          }
          if (!other) policies.set(key, { ...here, positive: item.positive });
          if (item.manager && !pm)
            managers.set(policyScope, { ...here, manager: item.manager });
        }
      }
      if ("children" in node) for (const child of node.children) visit(child);
    }
    visit(fromMarkdown(text));
  }
  const savedBytes = duplicates.reduce((sum, d) => sum + d.bytes, 0);
  const bytes = docs.reduce((n, d) => n + Buffer.byteLength(d.text), 0);
  return {
    duplicates,
    estimatedSavings:
      Math.ceil(bytes / 4) - Math.ceil((bytes - savedBytes) / 4),
    savingsPercent: bytes ? Math.round((savedBytes / bytes) * 1000) / 10 : 0,
  };
}
