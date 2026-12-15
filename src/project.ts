import {
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { isAbsolute, join, relative, sep, posix } from "node:path";
import { IgnoreMatcher } from "./ignore.js";

export type Finding = {
  severity: "error" | "warning";
  rule: string;
  file: string;
  line: number;
  message: string;
};
export type Add = (finding: Finding) => void;
export type Source = { file: string; scope: string; text: string };
export type Manifest = {
  scripts: Set<string>;
  manager?: string;
  name?: string;
  hasWorkspaces?: boolean;
};
export type AncestorManifest = {
  dir: string;
  manifest: Manifest;
  isWorkspaceRoot: boolean;
};
export const managers = ["npm", "pnpm", "yarn", "bun"];

export const skip = new Set([
  ".worktrees",
  ".tox",
  "__pycache__",
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  "dist",
  "build",
  "coverage",
  "vendor",
  ".next",
  ".nuxt",
  ".output",
  ".venv",
  "target",
  ".cache",
  ".turbo",
  ".yarn",
]);
export const instructions = new Set([
  "AGENTS.md",
  "AGENTS.override.md",
  "CLAUDE.md",
  "CLAUDE.local.md",
  "GEMINI.md",
  ".cursorrules",
  ".windsurfrules",
]);
const configs = [
  ".codex/config.toml",
  ".mcp.json",
  ".vscode/mcp.json",
  ".cursor/mcp.json",
  ".gemini/settings.json",
];
const locks = new Map([
  ["package-lock.json", "npm"],
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
]);

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function classify(file: string, name: string, directory: string) {
  if (instructions.has(name)) return { kind: "doc", scope: directory };
  for (const config of configs) {
    if (file === config || file.endsWith("/" + config))
      return { kind: "mcp", scope: file.slice(0, -config.length - 1) || "." };
  }
  const match =
    /^(?:(.+)\/)?(?:\.cursor\/rules\/.+\.mdc?|\.claude\/CLAUDE\.md|\.claude\/rules\/.+\.md|\.github\/(?:copilot-instructions\.md|instructions\/.+\.instructions\.md))$/.exec(
      file,
    );
  if (match) return { kind: "doc", scope: match[1] ?? "." };
  return undefined;
}

export function inventory(
  path: string,
  add: Add,
  options: { ignore?: string[]; respectGitignore?: boolean } = {},
) {
  const root = realpathSync(path);
  if (!statSync(root).isDirectory())
    throw new Error("Pass a project directory.");
  const matcher = new IgnoreMatcher(root, options);
  const docs: Source[] = [];
  const mcp: Source[] = [];
  const files = new Set<string>();
  const pythonTests = new Set<string>();
  const packages = new Map<string, Manifest | null>();
  const lockfiles = new Map<string, Set<string>>();
  const workspaceRoots = new Set<string>();
  const read = (file: string) => {
    const absolute = join(root, file);
    if (statSync(absolute).size > 1024 * 1024) {
      add({
        file,
        line: 1,
        severity: "error",
        rule: "file-too-large",
        message: "Skipped file larger than 1 MiB.",
      });
      return;
    }
    return readFileSync(absolute, "utf8").replace(/^\uFEFF/, "");
  };
  function visit(directory: string) {
    matcher.loadDirectory(directory);
    const entries = readdirSync(join(root, directory), {
      withFileTypes: true,
    }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const name = entry.name;
      const file = directory === "." ? name : directory + "/" + name;
      if (entry.isDirectory()) {
        if (!skip.has(name) && !matcher.isIgnored(file, true)) visit(file);
        continue;
      }
      if (!entry.isFile()) continue;
      if (matcher.isIgnored(file, false)) continue;
      if (posix.basename(directory) === "tests" && /^test.*\.py$/.test(name))
        pythonTests.add(posix.dirname(directory));
      if (
        /^(Cargo\.toml|package\.json|pyproject\.toml|requirements[.]txt|pytest[.]ini|setup[.]py|go[.]mod|composer[.]json|artisan|Dockerfile|(?:docker-)?compose[.]ya?ml|GNUmakefile|[Mm]akefile|README[.]md|tsconfig[.]json|nuxt[.]config[.][tj]s|tauri[.]conf[.]json)$/.test(
          name,
        ) ||
        (name.endsWith(".py") && directory === ".")
      )
        files.add(file);
      const lock = locks.get(name);
      if (lock) {
        files.add(file);
        const set = lockfiles.get(directory) ?? new Set<string>();
        set.add(lock);
        lockfiles.set(directory, set);
      }
      if (name === "pnpm-workspace.yaml") workspaceRoots.add(directory);
      if (name === "package.json") {
        const text = read(file);
        packages.set(directory, null);
        if (text === undefined) continue;
        try {
          const data: unknown = JSON.parse(text);
          if (
            !isObject(data) ||
            (data.scripts !== undefined && !isObject(data.scripts))
          )
            throw new Error();
          const manager = String(data.packageManager ?? "").split("@")[0]!;
          const pkgName =
            typeof data.name === "string" && data.name.trim()
              ? data.name.trim()
              : undefined;
          const hasWorkspaces =
            Array.isArray(data.workspaces) ||
            (isObject(data.workspaces) &&
              Array.isArray(data.workspaces.packages));
          packages.set(directory, {
            scripts: new Set(Object.keys(data.scripts ?? {})),
            manager: managers.includes(manager) ? manager : undefined,
            name: pkgName,
            hasWorkspaces,
          });
        } catch {
          add({
            file,
            line: 1,
            severity: "error",
            rule: "invalid-manifest",
            message: "Expected a JSON object with an optional scripts object.",
          });
        }
        continue;
      }
      const info = classify(file, name, directory);
      if (!info) continue;
      const text = read(file);
      if (text !== undefined)
        (info.kind === "doc" ? docs : mcp).push({
          file,
          scope: info.scope,
          text,
        });
    }
  }
  visit(".");
  function context(scope: string) {
    let manifest: Manifest | null | undefined;
    let manifestDir: string | undefined;
    let manager: string | undefined;
    const ancestors: AncestorManifest[] = [];
    let directory = scope;
    while (true) {
      const current = packages.get(directory);
      if (manifest === undefined) {
        if (current !== undefined) {
          manifest = current;
          manifestDir = directory;
        }
      } else if (current) {
        ancestors.push({
          dir: directory,
          manifest: current,
          isWorkspaceRoot: Boolean(
            current.hasWorkspaces || workspaceRoots.has(directory),
          ),
        });
      }
      const set = lockfiles.get(directory);
      manager ??=
        current?.manager ?? (set?.size === 1 ? [...set][0] : undefined);
      if (directory === ".") break;
      directory = posix.dirname(directory);
    }
    return { manifest, manifestDir, manager, ancestors };
  }
  function packageBySelector(selector: string) {
    const clean = selector
      .replace(/\\/g, "/")
      .replace(/^\.\//, "")
      .replace(/\/+$/, "");
    if (clean) {
      const direct = packages.get(clean);
      if (direct) return { dir: clean, manifest: direct };
    }
    const byName: { dir: string; manifest: Manifest }[] = [];
    const byBase: { dir: string; manifest: Manifest }[] = [];
    for (const [dir, m] of packages) {
      if (!m) continue;
      if (m.name === selector) byName.push({ dir, manifest: m });
      else if (dir !== "." && posix.basename(dir) === clean)
        byBase.push({ dir, manifest: m });
    }
    if (byName.length === 1) return byName[0];
    if (byName.length === 0 && byBase.length === 1) return byBase[0];
    return undefined;
  }
  function hasAnyScript(script: string) {
    for (const m of packages.values()) {
      if (m?.scripts.has(script)) return true;
    }
    return false;
  }
  return {
    root,
    docs,
    mcp,
    context,
    packageBySelector,
    hasAnyScript,
    files,
    pythonTests,
    matcher,
  };
}
export type Project = ReturnType<typeof inventory>;

// Resolve one component at a time so links never cause probes outside the tree.
export function localPath(root: string, target: string) {
  const path = relative(root, target);
  if (!path) return "ok";
  if (isAbsolute(path) || path === ".." || path.startsWith(".." + sep))
    return "outside";
  let current = root;
  for (const part of path.split(sep)) {
    current = join(current, part);
    try {
      const stat = lstatSync(current);
      if (stat.isSymbolicLink()) return "symlink";
    } catch (error) {
      if (
        ["ENOENT", "ENOTDIR"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        return "missing";
      throw error;
    }
  }
  return "ok";
}
