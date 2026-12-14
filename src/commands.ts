import type { CargoIndex } from "./cargo.js";
import { readFileSync, statSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { parse } from "yaml";
import { isObject, localPath, type Add, type Source } from "./project.js";

const compose = [
  "compose.yaml",
  "compose.yml",
  "docker-compose.yaml",
  "docker-compose.yml",
];
const makefiles = ["GNUmakefile", "makefile", "Makefile"];
const plain = /^[\w./-]+$/;
type Symbols = { file: string; names: Set<string> } | undefined;

export function commandChecks(
  root: string,
  add: Add,
  cargo: CargoIndex,
  verified: () => void,
) {
  const cache = new Map<string, Symbols>();
  function symbols(
    scope: string,
    kind: "composer" | "make" | "compose",
  ): Symbols {
    const key = scope + ":" + kind;
    if (cache.has(key)) return cache.get(key);
    const names =
      kind === "composer"
        ? ["composer.json"]
        : kind === "make"
          ? makefiles
          : compose;
    let found = false;
    const entries = readdirSync(join(root, scope));
    for (const name of names) {
      if (!entries.includes(name)) continue;
      const file = posix.join(scope, name),
        abs = join(root, file);
      if (localPath(root, abs) !== "ok") continue;
      found = true;
      const stat = statSync(abs);
      if (!stat.isFile() || stat.size > 1024 * 1024) break;
      const text = readFileSync(abs, "utf8");
      const targets = new Set<string>();
      try {
        if (kind === "make") {
          if (/^(?:-?include\s|sinclude\s)|^[^\t\n#]*[%$][^\n]*:/m.test(text))
            break;
          for (const match of text.matchAll(
            /^([\w./-]+(?: +[\w./-]+)*)[ \t]*:(?!=)/gm,
          )) {
            for (const t of match[1]!.split(/ +/)) targets.add(t);
          }
        } else {
          const parsed: unknown =
            kind === "compose"
              ? parse(text, {
                  logLevel: "silent",
                  maxAliasCount: 32,
                  merge: true,
                })
              : JSON.parse(text);
          if (!isObject(parsed)) throw new Error();
          if (kind === "compose" && parsed.include) break;
          const map =
            kind === "composer" ? (parsed.scripts ?? {}) : parsed.services;
          if (!isObject(map)) throw new Error();
          for (const k of Object.keys(map)) targets.add(k);
        }
      } catch {
        add({
          file,
          line: 1,
          severity: "error",
          rule: "invalid-command-manifest",
          message: `Cannot read ${kind} declarations.`,
        });
        break;
      }
      const result = { file, names: targets };
      cache.set(key, result);
      return result;
    }
    const inherited =
      found || scope === "." ? undefined : symbols(posix.dirname(scope), kind);
    cache.set(key, inherited);
    return inherited;
  }

  return function check(doc: Source, value: string, line: number) {
    const input = value
      .trim()
      .replace(/^(?:\$ +)?(?:rtk +)?/, "")
      .split(/&&|[;|]/, 1)[0]!
      .trim();
    const args = input.split(/\s+/);
    if (cargo.check(doc, args, line)) verified();
    const warn = (rule: string, message: string) =>
      add({ file: doc.file, line, rule, severity: "warning", message });
    function pathCheck(path: string | undefined, language: string) {
      if (
        !path ||
        !plain.test(path) ||
        path.startsWith("-") ||
        path.startsWith("/")
      )
        return;
      const status = localPath(root, join(root, doc.scope, path));
      if (status === "ok") verified();
      if (status === "missing")
        warn(
          "missing-command-path",
          `${language} path "${path}" is missing relative to ${doc.scope}.`,
        );
    }
    function target(
      kind: "composer" | "make" | "compose",
      name: string | undefined,
    ) {
      if (!name || !/^[\w.][\w:./-]*$/.test(name)) return;
      const model = symbols(doc.scope, kind);
      if (model?.names.has(name)) verified();
      if (model && !model.names.has(name)) {
        const label = {
          composer: "Composer script",
          make: "Make target",
          compose: "Compose service",
        }[kind];
        warn(
          `missing-${kind}-target`,
          `${label} "${name}" was not found in ${model.file}.`,
        );
      }
    }
    if (args[0] === "composer" && ["run", "run-script"].includes(args[1] ?? ""))
      target("composer", args[2]);
    if (args[0] === "make") {
      for (const a of args.slice(1)) {
        if (a.startsWith("-")) break;
        target("make", a);
      }
    }
    if (
      args[0] === "php" &&
      (args[1] === "artisan" || args[1]?.endsWith(".php"))
    )
      pathCheck(args[1], "PHP");
    if (/^python(?:3(?:\.\d+)?)?$/.test(args[0] ?? "")) {
      if (args[1]?.endsWith(".py")) pathCheck(args[1], "Python");
      if (args[1] === "-m" && args[2] === "pytest") args.splice(0, 2);
    }
    if (args[0] === "pytest" && args[1])
      pathCheck(args[1].split("::")[0], "pytest");
    if (args[0] === "go" && ["run", "test", "build"].includes(args[1] ?? "")) {
      for (const a of args.slice(2)) {
        if (a.startsWith("-")) break;
        if (a.startsWith("./") || a.endsWith(".go"))
          pathCheck(a.replace(/\/\.\.\.$/, ""), "Go");
      }
    }
    if (args[0] === "docker-compose") args.splice(0, 1, "docker", "compose");
    if (args[0] === "docker" && args[1] === "build") {
      const index = args.findIndex((a) => a === "-f" || a === "--file");
      if (index >= 0) pathCheck(args[index + 1], "Dockerfile");
    }
    if (args[0] === "docker" && args[1] === "compose") {
      const action = args[2];
      if (
        !action ||
        ![
          "run",
          "exec",
          "up",
          "start",
          "stop",
          "restart",
          "build",
          "logs",
          "pull",
        ].includes(action)
      )
        return;
      for (const a of args.slice(3)) {
        if (
          [
            "-d",
            "-T",
            "--build",
            "--detach",
            "--rm",
            "--no-deps",
            "-f",
            "--follow",
          ].includes(a)
        )
          continue;
        if (a.startsWith("-")) break;
        target("compose", a);
        if (action === "run" || action === "exec") break;
      }
    }
  };
}
