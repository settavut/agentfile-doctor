import { readFileSync, statSync } from "node:fs";
import { posix, join } from "node:path";
import { parse } from "smol-toml";
import { minimatch } from "minimatch";
import {
  isObject,
  localPath,
  type Add,
  type Project,
  type Source,
} from "./project.js";

type Crate = {
  file: string;
  dir: string;
  name?: string;
  members?: string[];
  exclude: string[];
};
function patterns(value: unknown) {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.some((s) => typeof s !== "string" || !s || s.length > 512)
  )
    throw new Error();
  return value as string[];
}

export function cargoIndex(project: Project, add: Add) {
  const crates: Crate[] = [];
  for (const file of project.files) {
    if (posix.basename(file) !== "Cargo.toml") continue;
    const absolute = join(project.root, file);
    try {
      if (statSync(absolute).size > 1024 * 1024) throw new Error();
      const data = parse(readFileSync(absolute, "utf8"));
      const name = isObject(data.package) ? data.package.name : undefined;
      const ws = data.workspace;
      if (
        (data.package !== undefined && typeof name !== "string") ||
        (ws !== undefined && !isObject(ws)) ||
        (!name && !ws)
      )
        throw new Error();
      crates.push({
        file,
        dir: posix.dirname(file),
        name: typeof name === "string" ? name : undefined,
        members: ws ? patterns(ws.members) : undefined,
        exclude: ws ? patterns(ws.exclude) : [],
      });
    } catch {
      add({
        file,
        line: 1,
        rule: "invalid-cargo",
        severity: "error",
        message: "Cannot read the Cargo package or workspace declaration.",
      });
    }
  }
  const byDir = new Map(crates.map((c) => [c.dir, c]));
  const memberDirs = new Set<string>();
  const workspaces = new Map<string, Set<string>>();
  for (const ws of crates) {
    if (!ws.members) continue;
    const names = new Set<string>();
    if (ws.name) names.add(ws.name);
    workspaces.set(ws.dir, names);
    for (const pattern of ws.members) {
      const dir = posix.normalize(pattern).replace(/\/$/, "") || ".";
      if (posix.isAbsolute(dir) || dir === ".." || dir.startsWith("../"))
        continue;
      const match = (path: string, glob: string) =>
        minimatch(path, glob, {
          nonegate: true,
          noext: true,
          nobrace: true,
          dot: true,
        });
      const literal = !/[*?[]/.test(dir);
      const candidates = literal
        ? [byDir.get(posix.join(ws.dir, dir))].filter((c): c is Crate => !!c)
        : crates.filter((c) =>
            match(posix.relative(ws.dir, c.dir) || ".", dir),
          );
      const target = posix.join(ws.dir, dir, "Cargo.toml");
      if (
        literal &&
        !candidates.length &&
        !project.files.has(target) &&
        localPath(project.root, join(project.root, target)) === "missing"
      )
        add({
          file: ws.file,
          line: 1,
          rule: "missing-cargo-member",
          severity: "warning",
          message:
            "A declared workspace directory has no Cargo.toml. Check the members list.",
        });
      for (const c of candidates)
        if (
          c.name &&
          !ws.exclude.some((ex) =>
            match(posix.relative(ws.dir, c.dir), posix.normalize(ex)),
          )
        ) {
          names.add(c.name);
          memberDirs.add(c.dir);
        }
    }
  }
  function nearest(scope: string) {
    let local: Crate | undefined;
    for (let d = scope; ; d = posix.dirname(d)) {
      const c = byDir.get(d);
      if (c) local ??= c;
      const names = workspaces.get(d);
      if (names && (!local?.name || names.has(local.name))) return names;
      if (d === ".") return local?.name ? new Set([local.name]) : undefined;
    }
  }
  function check(doc: Source, args: string[], line: number) {
    if (args[0] !== "cargo") return false;
    const parts = args.slice(
      1,
      args.includes("--") ? args.indexOf("--") : undefined,
    );
    if (parts[0]?.startsWith("+")) parts.shift();
    if (
      !/^(?:build|check|test|run|bench|clippy|doc|clean|tree|fmt|rustc)$/.test(
        parts[0] ?? "",
      )
    )
      return false;
    let scope = doc.scope;
    const warn = (rule: string, message: string) =>
      add({ file: doc.file, line, severity: "warning", rule, message });
    const m = parts.findIndex(
      (a) => a === "--manifest-path" || a.startsWith("--manifest-path="),
    );
    if (m >= 0) {
      const path =
        parts[m] === "--manifest-path" ? parts[m + 1] : parts[m]!.slice(16);
      if (!path || !/^[\w./-]+$/.test(path) || posix.isAbsolute(path))
        return false;
      const file = posix.join(scope, path);
      const status = localPath(project.root, join(project.root, file));
      if (status === "missing")
        warn(
          "missing-cargo-manifest",
          "The referenced Cargo manifest does not exist.",
        );
      if (status !== "ok" || !project.files.has(file)) return false;
      scope = posix.dirname(file);
    }
    const names = nearest(scope);
    if (!names) return false;
    let matched = true;
    for (let i = 1; i < parts.length; i++) {
      const arg = parts[i]!;
      const name =
        arg === "-p" || arg === "--package"
          ? parts[++i]
          : /^(?:--package=|-p=?)([\w-]+)$/.exec(arg)?.[1];
      if (name && /^[\w-]+$/.test(name) && !names.has(name)) {
        matched = false;
        warn(
          "missing-cargo-package",
          `Package "${name}" was not found among the declared Cargo packages.`,
        );
      }
    }
    return matched;
  }
  return {
    check,
    summary: {
      packages: crates.filter((c) => c.name).length,
      workspaces: workspaces.size,
    },
    memberDirs,
    workspaceDirs: new Set(workspaces.keys()),
  };
}
export type CargoIndex = ReturnType<typeof cargoIndex>;
