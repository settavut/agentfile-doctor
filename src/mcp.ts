import {
  parseTree,
  getNodeValue,
  findNodeAtLocation,
  type ParseError,
} from "jsonc-parser";
import { parse, TomlError } from "smol-toml";
import { isDeepStrictEqual } from "node:util";
import { isObject, type Source, type Add } from "./project.js";

type Server = { name: string; line: number; definition: unknown };
type Invalid = (line: number, message: string) => void;

function codexServers(text: string, invalid: Invalid): Server[] {
  try {
    const servers = parse(text).mcp_servers;
    if (servers === undefined) return [];
    if (!isObject(servers)) {
      invalid(1, "Expected an mcp_servers table.");
      return [];
    }
    const lines = new Map<string, number>();
    for (const [i, row] of text.split("\n").entries()) {
      const name = /^\s*\[\s*mcp_servers\s*\.\s*["']?([\w-]+)["']?\s*\]/.exec(
        row,
      )?.[1];
      if (name) lines.set(name, i + 1);
    }
    return Object.entries(servers).map(([name, definition]) => ({
      name,
      definition,
      line: lines.get(name) ?? 1,
    }));
  } catch (e) {
    // Parser messages can contain the original line, including credentials.
    invalid(e instanceof TomlError ? e.line : 1, "Could not parse Codex TOML.");
    return [];
  }
}

function jsonServers({ file, text }: Source, invalid: Invalid): Server[] {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: true });
  let cursor = 0,
    line = 1;
  function advance(offset: number) {
    while (cursor < offset) if (text[cursor++] === "\n") line++;
    return line;
  }
  if (errors.length || root?.type !== "object") {
    invalid(
      advance(errors[0]?.offset ?? 0),
      "Expected a JSON or JSONC object.",
    );
    return [];
  }
  const key = file.endsWith(".vscode/mcp.json") ? "servers" : "mcpServers";
  const servers = findNodeAtLocation(root, [key]);
  if (!servers && file.endsWith(".gemini/settings.json")) return [];
  if (servers?.type !== "object") {
    invalid(advance(servers?.offset ?? 0), `Expected a ${key} object.`);
    return [];
  }
  return (servers.children ?? []).map((prop) => ({
    name: prop.children![0]!.value as string,
    line: advance(prop.offset),
    definition: getNodeValue(prop.children![1]!),
  }));
}

export function inspectServers(files: Source[], add: Add) {
  const seen = new Map<
    string,
    { file: string; line: number; definition: unknown }
  >();
  let count = 0;
  for (const source of files) {
    const { file, text, scope } = source;
    const invalid: Invalid = (line, message) =>
      add({ file, line, severity: "error", rule: "invalid-mcp", message });
    const servers = file.endsWith(".toml")
      ? codexServers(text, invalid)
      : jsonServers(source, invalid);
    const local = new Set<string>();
    for (const { name, line, definition } of servers) {
      const label = JSON.stringify(name);
      if (local.has(name)) {
        invalid(line, `Duplicate server ${label}.`);
        continue;
      }
      local.add(name);
      if (
        !isObject(definition) ||
        !["command", "url", "serverUrl", "httpUrl"].some(
          (k) => typeof definition[k] === "string" && definition[k].trim(),
        ) ||
        (definition.args !== undefined &&
          (!Array.isArray(definition.args) ||
            !definition.args.every((v) => typeof v === "string")))
      ) {
        invalid(
          line,
          `Check server ${label}. Provide a command or URL and use a string array for args.`,
        );
        continue;
      }
      count++;
      const id = JSON.stringify([scope, name]);
      const other = seen.get(id);
      if (other && !isDeepStrictEqual(other.definition, definition)) {
        add({
          file,
          line,
          rule: "mcp-drift",
          severity: "warning",
          message: `Server ${label} differs from ${other.file}:${other.line}. Compare the two definitions.`,
        });
      } else if (!other) seen.set(id, { file, line, definition });
    }
  }
  return count;
}
