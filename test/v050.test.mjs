import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { audit } from "../dist/audit.js";
import { compare } from "../dist/baseline.js";
import { inspect } from "../dist/context.js";
import { scanWorkspace } from "../dist/workspace.js";
import { fixture } from "./fixture.mjs";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function run(cwd, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
  });
}

test("workspace scanner does not collapse child repos when parent has a loose .py script", () => {
  const parent = fixture({
    "helper.py": "print('utility')\n",
    "repo-a/.git/HEAD": "ref: refs/heads/main\n",
    "repo-a/AGENTS.md": "# Repo A\n\nSee [readme](README.md).\n",
    "repo-a/README.md": "# A\n",
    "repo-b/.git/HEAD": "ref: refs/heads/main\n",
    "repo-b/AGENTS.md": "# Repo B\n\nSee [readme](README.md).\n",
    "repo-b/README.md": "# B\n",
  });
  const standalone = fixture({
    "tool.py": "print('standalone')\n",
    "assets/logo.txt": "logo\n",
  });
  try {
    const rows = scanWorkspace([parent.root], false);
    assert.deepEqual(
      rows.map((r) => r.name),
      ["repo-a", "repo-b"],
    );
    const single = scanWorkspace([standalone.root], false);
    assert.equal(single.length, 1);
    assert.deepEqual(single[0].report.stack, ["Python"]);
  } finally {
    parent.cleanup();
    standalone.cleanup();
  }
});

test("baseline distinguishes different instruction conflicts while tolerating moved lines", () => {
  const project = fixture({
    "AGENTS.md": "# Guide\n\nAlways use pnpm.\nNever use pnpm.\n",
  });
  try {
    const first = audit(project.root);
    assert.equal(first.findings.length, 1);
    assert.equal(first.findings[0].rule, "instruction-conflict");

    // Moving the same conflict to different lines stays matched.
    project.put(
      "AGENTS.md",
      "# Guide\n\nIntro paragraph.\n\nAlways use pnpm.\nNever use pnpm.\n",
    );
    const moved = audit(project.root);
    assert.deepEqual(compare(first.findings, moved.findings), {
      existing: 1,
      resolved: 0,
      newFindings: [],
    });

    // Replacing it with a different conflict in the same file registers as resolved + new.
    project.put(
      "AGENTS.md",
      "# Guide\n\nAlways run tests.\nNever run tests.\n",
    );
    const changed = audit(project.root);
    const diff = compare(first.findings, changed.findings);
    assert.equal(diff.existing, 0);
    assert.equal(diff.resolved, 1);
    assert.equal(diff.newFindings.length, 1);
    assert.match(diff.newFindings[0].message, /run tests/);

    // Competing package manager conflicts also carry specific manager names.
    project.put("AGENTS.md", "# Guide\n\nUse pnpm.\nUse yarn.\n");
    const pm1 = audit(project.root);
    project.put("AGENTS.md", "# Guide\n\nUse pnpm.\nUse bun.\n");
    const pm2 = audit(project.root);
    const pmDiff = compare(pm1.findings, pm2.findings);
    assert.equal(pmDiff.existing, 0);
    assert.equal(pmDiff.resolved, 1);
    assert.equal(pmDiff.newFindings.length, 1);
    assert.match(pmDiff.newFindings[0].message, /pnpm vs bun/);
  } finally {
    project.cleanup();
  }
});

test("discovery and deep tracing respect root and nested .gitignore rules", () => {
  const project = fixture({
    ".gitignore": "local-sandbox/\n*.draft.md\n!kept.draft.md\n",
    "AGENTS.md":
      "# Root\n\nSee [guide](docs/guide.md) and [scratch](local-sandbox/note.md).\n",
    "docs/guide.md": "# Guide\n\nSee [ignored](../ignored.draft.md).\n",
    "local-sandbox/AGENTS.md": "@missing.md\n",
    "local-sandbox/note.md": "# Scratch note\n",
    "ignored.draft.md": "# Draft\n",
    "kept.draft.md": "# Kept\n",
    "sub/.gitignore": "tmp/\n",
    "sub/tmp/AGENTS.md": "@also-missing.md\n",
  });
  try {
    const report = audit(project.root, { deep: true });
    assert.deepEqual(report.instructions, ["AGENTS.md"]);
    assert.deepEqual(report.findings, []);
    assert.deepEqual(
      report.references.files.map((f) => f.file),
      ["docs/guide.md"],
    );

    // Turning off respectGitignore scans local-sandbox again.
    project.put(".agentdoctor.json", { respectGitignore: false });
    const unfiltered = audit(project.root);
    assert.ok(unfiltered.instructions.includes("local-sandbox/AGENTS.md"));
    assert.ok(unfiltered.findings.some((f) => f.rule === "missing-file"));
  } finally {
    project.cleanup();
  }
});

test(".agentdoctor.json supports ignore, maxTokens, rule overrides and validates errors", () => {
  const project = fixture({
    ".agentdoctor.json": {
      ignore: ["archive/**"],
      maxTokens: 20,
      rules: {
        "context-budget": "error",
        "instruction-conflict": "off",
      },
    },
    "AGENTS.md":
      "# Project guide\n\nSee [readme](README.md).\n\nAlways run tests.\nNever run tests.\n\nExtra words to exceed twenty estimated tokens in this file.\n",
    "README.md": "# Readme\n",
    "archive/old/AGENTS.md": "@missing.md\n",
  });
  try {
    const report = audit(project.root);
    assert.deepEqual(report.instructions, ["AGENTS.md"]);
    assert.equal(report.findings.length, 1);
    assert.equal(report.findings[0].rule, "context-budget");
    assert.equal(report.findings[0].severity, "error");
    assert.equal(report.errors, 1);
    assert.equal(report.warnings, 0);

    // Explicit CLI --max-tokens overrides config maxTokens.
    const cliOverride = run(project.root, "--max-tokens", "500", "--json");
    assert.equal(cliOverride.status, 0);
    const parsed = JSON.parse(cliOverride.stdout);
    assert.equal(parsed.findings.length, 0);
    assert.equal(parsed.score, 100);

    // inspect also honors .agentdoctor.json rules and maxTokens.
    const inspected = inspect(project.root, "codex", ".");
    assert.equal(
      inspected.findings.some((f) => f.rule === "instruction-conflict"),
      false,
    );
    assert.equal(
      inspected.findings.some(
        (f) => f.rule === "context-budget" && f.severity === "error",
      ),
      true,
    );

    // Invalid config options produce invalid-config error findings.
    project.put(".agentdoctor.json", {
      unknownOption: true,
      rules: { "made-up-rule": "off", "invalid-config": "off" },
    });
    const invalid = audit(project.root);
    const configErrors = invalid.findings.filter(
      (f) => f.rule === "invalid-config",
    );
    assert.equal(configErrors.length, 3);
    assert.ok(configErrors.every((f) => f.severity === "error"));

    // Malformed JSON config produces invalid-config without echoing secrets.
    project.put(".agentdoctor.json", "{ secret_token: broken");
    const malformed = audit(project.root);
    const parseErr = malformed.findings.find(
      (f) => f.rule === "invalid-config",
    );
    assert.ok(parseErr);
    assert.doesNotMatch(parseErr.message, /secret_token/);
  } finally {
    project.cleanup();
  }
});

test("explain lists all rules and explains a specific rule in text and JSON", () => {
  const list = run(repoRoot, "explain", "--json");
  assert.equal(list.status, 0);
  const { rules } = JSON.parse(list.stdout);
  assert.ok(Array.isArray(rules));
  assert.ok(rules.length >= 26);
  assert.ok(rules.some((r) => r.id === "missing-script"));
  assert.ok(rules.some((r) => r.id === "invalid-config"));

  const one = run(repoRoot, "explain", "missing-script");
  assert.equal(one.status, 0);
  assert.match(one.stdout, /missing-script/);
  assert.match(one.stdout, /\.agentdoctor\.json/);

  const oneJson = run(repoRoot, "explain", "instruction-conflict", "--json");
  assert.equal(oneJson.status, 0);
  const info = JSON.parse(oneJson.stdout);
  assert.equal(info.id, "instruction-conflict");
  assert.equal(info.defaultSeverity, "warning");

  const unknown = run(repoRoot, "explain", "does-not-exist");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown rule/);
});

test("badge renders SVG, Shields.io JSON and Markdown and writes safely", () => {
  const project = fixture({
    "AGENTS.md": "# App\n\nRead [readme](README.md).\n",
    "README.md": "# App\n",
  });
  try {
    const svg = run(project.root, "badge", ".");
    assert.equal(svg.status, 0);
    assert.match(svg.stdout, /<svg\b/);
    assert.match(svg.stdout, /100\/100/);

    const json = run(project.root, "badge", ".", "--format", "json");
    assert.equal(json.status, 0);
    const data = JSON.parse(json.stdout);
    assert.equal(data.schemaVersion, 1);
    assert.equal(data.label, "Agent Doctor");
    assert.equal(data.message, "100/100");
    assert.equal(data.color, "brightgreen");

    const md = run(
      project.root,
      "badge",
      ".",
      "--format",
      "markdown",
      "--style",
      "flat-square",
      "--label",
      "Agent Health",
    );
    assert.equal(md.status, 0);
    assert.match(
      md.stdout,
      /!\[Agent Health\]\(https:\/\/img\.shields\.io\/badge\/Agent_Health-100%2F100-brightgreen\?.*style=flat-square/,
    );

    // Exclusive file write, then refuse without --force, then overwrite with --force.
    const outPath = join(project.root, "badge.svg");
    const firstWrite = run(project.root, "badge", ".", "--output", outPath);
    assert.equal(firstWrite.status, 0);
    assert.match(readFileSync(outPath, "utf8"), /100\/100/);

    const secondWrite = run(project.root, "badge", ".", "--output", outPath);
    assert.equal(secondWrite.status, 2);

    const forceWrite = run(
      project.root,
      "badge",
      ".",
      "--output",
      outPath,
      "--force",
    );
    assert.equal(forceWrite.status, 0);

    // Refuse writing through a symlink even with --force.
    const targetFile = join(project.root, "outside.txt");
    writeFileSync(targetFile, "keep");
    const linkPath = join(project.root, "link.svg");
    symlinkSync(targetFile, linkPath);
    const symWrite = run(
      project.root,
      "badge",
      ".",
      "--output",
      linkPath,
      "--force",
    );
    assert.equal(symWrite.status, 2);
    assert.equal(readFileSync(targetFile, "utf8"), "keep");
  } finally {
    project.cleanup();
  }
});

test("action.yml is valid composite GitHub Action with safe env-based inputs", () => {
  const raw = readFileSync(join(repoRoot, "action.yml"), "utf8");
  const action = parse(raw);
  assert.equal(action.runs.using, "composite");
  assert.ok(action.inputs.path);
  assert.ok(action.inputs.strict);
  assert.ok(action.inputs.baseline);
  assert.ok(action.outputs.score);
  assert.ok(action.outputs.errors);
  assert.ok(action.outputs.warnings);
  for (const step of action.runs.steps) {
    if (typeof step.run === "string") {
      assert.doesNotMatch(
        step.run,
        /\$\{\{\s*inputs\./,
        "action.yml must not interpolate inputs directly inside run scripts",
      );
    }
  }
});
