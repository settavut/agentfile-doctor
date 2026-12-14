import { readFileSync } from "node:fs";
import type { Row } from "./workspace.js";

function esc(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, "");
}
const fmt = (n: number) => n.toLocaleString("en-US");
export function htmlReport(rows: Row[]) {
  const deep = rows.some((r) => r.report.references);
  const scored = rows.filter((r) => r.report.score !== null);
  function bars(extra: boolean) {
    const value = (r: Row["report"]) =>
      extra ? (r.references?.additionalTokens ?? 0) : r.estimatedTokens;
    const max = scored.reduce((n, row) => Math.max(n, value(row.report)), 1);
    return scored
      .map(({ name, report: r }) => {
        const tag = extra ? "b" : "i";
        const partial = extra && r.references?.limited;
        return `<div class="chart"><strong>${esc(name)}</strong><div class="track"><${tag} style="width:${(100 * value(r)) / max}%"></${tag}></div><span>${fmt(value(r))}${partial ? " (partial)" : ""}</span></div>`;
      })
      .join("");
  }
  const charts =
    bars(false) +
    (deep
      ? `<div class="legend"><span class="extra">Additional reading · separate scale</span></div>${bars(true)}`
      : "");
  const projects = rows
    .map(({ name, report: r }) => {
      const state =
        r.score === null
          ? "unscored"
          : r.errors || r.warnings
            ? "review"
            : "pass";
      const info =
        r.score === null
          ? "No usable guide"
          : state === "review"
            ? "Review"
            : "Passed";
      const details = r.findings
        .map(
          (f) =>
            `<li><strong>${esc(f.rule)}</strong> · ${esc(f.file)}:${f.line}<br>${esc(f.message)}</li>`,
        )
        .join("");
      const docs = r.references?.files
        .map(
          (f) =>
            `<li><code>${esc(f.file)}</code> · ~${fmt(f.estimatedTokens)} tokens <small>via ${esc(f.from)}:${f.line}</small></li>`,
        )
        .join("");
      return `<details class="project" data-state="${state}" data-score="${r.score ?? -1}" data-tokens="${r.estimatedTokens}" data-name="${esc(name)}">
     <summary><span class="title">${esc(name)}<small>${esc(r.stack.join(" · ") || "No recognized stack")}</small></span>
     <span class="status ${state}">${info}</span><span>${r.score === null ? "—" : r.score + "/100"}</span>
     <span>${r.instructions.length} ${r.instructions.length === 1 ? "file" : "files"}</span></summary>
     <section>${details ? `<ul>${details}</ul>` : ""}
       ${r.score === null ? "<p>Preview a starter guide with <code>agentfile-doctor generate</code> from the project directory.</p>" : `<p>${r.coverage.rootGuide ? "Root guide found" : "Scoped guides only"} · Static matches · ${r.coverage.verified} · Score ceiling ${r.coverage.ceiling}</p>`}
       ${r.cargo.packages || r.cargo.workspaces ? `<p>Cargo packages · ${r.cargo.packages} &nbsp; Workspaces · ${r.cargo.workspaces}</p>` : ""}
       ${r.instructions.length ? `<p>Instructions · ${r.instructions.map((f) => `<code>${esc(f)}</code>`).join(", ")}</p>` : ""}
       ${docs ? `<h3>Additional reading</h3><ul>${docs}</ul>` : ""}${r.references?.limited ? "<p>Traversal limit reached. This estimate is partial.</p>" : ""}
     </section></details>`;
    })
    .join("");
  const template = readFileSync(
    new URL("../docs/report.html", import.meta.url),
    "utf8",
  );
  const values: Record<string, string> = {
    projects,
    charts,

    count: String(rows.length),
    scored: String(scored.length),
    missing: String(rows.length - scored.length),
    date: new Date().toISOString().slice(0, 10),
  };
  return template.replace(
    /\{\{(\w+)\}\}/g,
    (_, key: string) => values[key] ?? "",
  );
}
