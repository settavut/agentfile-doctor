import { realpathSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { Finding } from "./project.js";

function escapeData(text: string) {
  return stripVTControlCharacters(text)
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A")
    .replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, "?");
}

function property(text: string) {
  return escapeData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

export function annotations(root: string, findings: Finding[]) {
  const workspace = realpathSync(process.env.GITHUB_WORKSPACE || process.cwd());
  const directory = relative(workspace, realpathSync(root));
  const inWorkspace =
    !isAbsolute(directory) &&
    directory !== ".." &&
    !directory.startsWith(".." + sep);
  const prefix =
    directory && inWorkspace ? directory.split(sep).join("/") + "/" : "";
  return findings.map((f) => {
    const file = prefix + f.file;
    const location =
      f.file === "." ? "" : `file=${property(file)},line=${f.line},`;
    return `::${f.severity} ${location}title=Agent Doctor / ${property(f.rule)}::${escapeData(f.message)}`;
  });
}
