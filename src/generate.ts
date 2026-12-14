import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { loadConfig } from "./config.js";
import { inventory, type Project, type Finding } from "./project.js";
import { cargoIndex, type CargoIndex } from "./cargo.js";

function detect(name: string) {
  if (name === "Cargo.toml") return "Rust";
  if (name === "tauri.conf.json") return "Tauri";
  if (name === "package.json") return "Node.js";
  if (name === "tsconfig.json") return "TypeScript";
  if (/^nuxt\.config/.test(name)) return "Nuxt";
  if (name === "artisan") return "Laravel";
  if (name === "composer.json") return "PHP";
  if (name === "go.mod") return "Go";
  if (
    name === "pyproject.toml" ||
    name.startsWith("requirements.") ||
    name.endsWith(".py") ||
    name === "pytest.ini"
  )
    return "Python";
  if (name === "Dockerfile" || name.includes("compose.")) return "Docker";
  if (/makefile$/i.test(name)) return "Make";
}

export function stack(project: Project) {
  const tools = new Set<string>();
  for (const file of project.files) {
    const tool = detect(posix.basename(file));
    if (tool) tools.add(tool);
  }
  return [...tools].sort();
}

export function starter(project: Project, cargo: CargoIndex) {
  const tools = stack(project);
  const lines = ["# Project instructions", ""];
  if (tools.length)
    lines.push("Detected tools include " + tools.join(", ") + ".", "");
  if (project.files.has("README.md"))
    lines.push(
      "Read the [project README](README.md) before making changes.",
      "",
    );
  const scopes = new Set(["."]);
  const readSmall = (file: string) => {
    if (!project.files.has(file)) return "";
    const full = join(project.root, file);
    return statSync(full).size <= 1024 * 1024 ? readFileSync(full, "utf8") : "";
  };
  for (const file of project.files) {
    const dir = posix.dirname(file);
    if (
      dir !== "." &&
      /^[a-z0-9_][\w-]*(?:\/[a-z0-9_][\w-]*)?$/i.test(dir) &&
      detect(posix.basename(file))
    )
      scopes.add(dir);
  }
  const scripts = [...project.files]
    .filter((f) => /^[a-zA-Z_][\w-]*\.py$/.test(f))
    .sort();
  if (scripts.length) {
    lines.push(
      "## Python scripts",
      "",
      "Review inputs, outputs and side effects before running scripts. Root files include",
      "",
      ...scripts.slice(0, 8).map((f) => "- [" + f + "](" + f + ")"),
      "",
    );
  }
  let hasCommands = false;
  for (const scope of [...scopes].sort()) {
    const has = (name: string) => project.files.has(posix.join(scope, name));
    const checks: string[] = [];
    const { manifest, manager } = project.context(scope);
    if (has("package.json") && manifest) {
      const pm = manager ?? "npm";
      checks.push(
        `${pm} ${pm === "npm" && has("package-lock.json") ? "ci" : "install"}`,
      );
      for (const name of ["build", "typecheck", "lint", "test", "check"]) {
        if (manifest.scripts.has(name)) checks.push(`${pm} run ${name}`);
      }
    }
    if (
      has("Cargo.toml") &&
      (!cargo.memberDirs.has(scope) || cargo.workspaceDirs.has(scope))
    ) {
      const flag = cargo.workspaceDirs.has(scope) ? " --workspace" : "";
      checks.push("cargo check" + flag, "cargo test" + flag);
    }
    if (has("artisan")) checks.push("php artisan test");
    else if (has("composer.json")) checks.push("composer validate");
    if (has("go.mod")) checks.push("go test ./...");
    const declaredPytest =
      has("pytest.ini") ||
      ["pyproject.toml", "requirements.txt"].some((name) =>
        /\bpytest\b/.test(readSmall(posix.join(scope, name))),
      );
    if (declaredPytest) checks.push("python -m pytest");
    else if (project.pythonTests.has(scope))
      checks.push("python -m unittest discover -s tests");
    const make = ["GNUmakefile", "makefile", "Makefile"].find(has);
    if (make) {
      const targets = readSmall(posix.join(scope, make));
      const task = ["check", "test", "lint"].find((name) =>
        new RegExp("^" + name + "[ \t]*:(?!=)", "m").test(targets),
      );
      if (task) checks.push("make " + task);
    }
    if (
      [
        "compose.yaml",
        "compose.yml",
        "docker-compose.yaml",
        "docker-compose.yml",
      ].some(has)
    )
      checks.push("docker compose config --quiet");
    if (!checks.length) continue;
    if (!hasCommands) {
      lines.push(
        "Review prerequisites before running checks. Start each command block from the repository root.",
        "",
      );
      hasCommands = true;
    }
    lines.push(
      scope === "."
        ? "## Working from the project root"
        : "## Working in " + "`" + scope + "`",
      "",
      "```sh",
      ...(scope === "." ? [] : ["cd " + scope]),
      ...checks,
      "```",
      "",
    );
  }
  if (tools.includes("Python"))
    lines.push(
      "Use the project virtual environment. Confirm which test runner the project uses before running tests.",
      "",
    );
  if (tools.includes("Make"))
    lines.push(
      "Review the local Makefile before selecting a build or test target.",
      "",
    );
  lines.push(
    "## Before submitting",
    "",
    "- Review the diff and keep changes focused on the request.",
    "- Report which checks ran and any checks that could not run.",
    "",
  );
  return lines.join("\n");
}

export function generate(path: string, write: boolean) {
  const root = realpathSync(path);
  if (!statSync(root).isDirectory())
    throw new Error("Pass a project directory.");
  const issues: Finding[] = [];
  const add = (f: Finding) => {
    issues.push(f);
  };
  const config = loadConfig(root, add);
  const project = inventory(root, add, {
    ignore: config.ignore,
    respectGitignore: config.respectGitignore,
  });
  const cargo = cargoIndex(project, add);
  const text = starter(project, cargo);
  if (write) {
    if (issues.length)
      throw new Error(
        "Resolve manifest or inventory errors before writing a guide.",
      );
    writeFileSync(join(project.root, "AGENTS.md"), text, { flag: "wx" });
  }
  return { stack: stack(project), text, written: write, issues };
}
