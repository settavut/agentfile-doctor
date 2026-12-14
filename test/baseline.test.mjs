import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fixture } from "./fixture.mjs";
import { compare } from "../dist/baseline.js";

function setup(t, files) {
  const { root, put, cleanup } = fixture(files);
  t.after(cleanup);
  function run(...args) {
    return spawnSync(
      process.execPath,
      [fileURLToPath(new URL("../dist/cli.js", import.meta.url)), ...args],
      {
        encoding: "utf8",
        cwd: root,
        env: { ...process.env, GITHUB_WORKSPACE: root },
      },
    );
  }
  return { root, put, run };
}

test("save exclusively, ignore moved lines, count extra copies and resolved issues", (t) => {
  const { root, put, run } = setup(t, {
    "AGENTS.md": "@first.md\n@second.md\n",
  });
  const baseline = join(root, "base.json");
  assert.equal(run("--save-baseline", "base.json").status, 0);
  const before = readFileSync(baseline, "utf8");
  assert.equal(JSON.parse(before).errors, 2);
  put("AGENTS.md", "# Guide\n\n@first.md\n");
  assert.equal(run("--save-baseline", "base.json").status, 2);
  assert.equal(readFileSync(baseline, "utf8"), before);
  const moved = run("--baseline", "base.json", "--strict");
  assert.equal(moved.status, 0);
  assert.match(moved.stdout, /0 new  ·  1 existing  ·  1 resolved/);
  assert.doesNotMatch(moved.stdout, /first.md/);
  put("AGENTS.md", "# Guide\n\n@first.md\n@first.md");
  const duplicate = run("--baseline", "base.json", "--json");
  assert.equal(duplicate.status, 1);
  const report = JSON.parse(duplicate.stdout);
  assert.equal(report.errors, 2);
  assert.equal(report.baseline.newFindings.length, 1);
  assert.equal(report.baseline.newFindings[0].line, 4);
  put("AGENTS.md", "@third.md");
  const changed = run("--baseline", "base.json", "--github");
  assert.equal(changed.status, 1);
  assert.match(
    changed.stdout,
    /::error file=AGENTS.md,line=1,title=Agent Doctor \/ missing-file::/,
  );
  assert.match(changed.stdout, /1 new  ·  0 existing  ·  2 resolved/);
});

test("new warnings only fail strict mode, with or without annotations", (t) => {
  const { run, put } = setup(t, { "AGENTS.md": "@existing.md" });
  assert.equal(run("--save-baseline", "base.json").status, 0);
  put("CLAUDE.md", " ");
  const result = run("--baseline", "base.json", "--github");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^::warning file=CLAUDE.md,line=1,/);
  assert.doesNotMatch(result.stdout, /::error/);
  assert.equal(run("--baseline", "base.json", "--strict").status, 1);
});

test("invalid baseline and conflicting options fail before file creation", (t) => {
  const { run, root, put } = setup(t, { "broken.json": "secret-not-json" });
  for (const args of [
    ["--baseline", "broken.json", "--fix"],
    ["--baseline", "absent.json"],
    ["--json", "--github"],
    ["--save-baseline", "base.json", "--fix"],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.doesNotMatch(result.stderr, /secret-not-json/);
  }
  put("broken.json", { findings: [], errors: 1, warnings: 0 });
  assert.equal(run("--baseline", "broken.json").status, 2);
  assert.equal(existsSync(join(root, "AGENTS.md")), false);
  assert.equal(existsSync(join(root, "base.json")), false);
});

test(
  "GitHub output uses workspace paths and escapes command delimiters",
  { skip: process.platform === "win32" },
  (t) => {
    const { run } = setup(t, {
      "apps/x%,:\n::warning::oops/AGENTS.md": "[bad](no.md)",
    });
    const output = run("apps", "--github");
    assert.equal(output.status, 1);
    assert.match(
      output.stdout,
      /^::error file=apps\/x%25%2C%3A%0A%3A%3Awarning%3A%3Aoops\/AGENTS.md,line=1,/,
    );
    assert.equal(output.stdout.trim().split("\n").length, 2);
  },
);

test("cross-file diagnostics can move on both sides", () => {
  const finding = {
    file: "CLAUDE.md",
    rule: "mixed-managers",
    severity: "warning",
    line: 1,
    message: "Found npm here and pnpm in AGENTS.md:1.",
  };
  const moved = {
    ...finding,
    line: 3,
    message: "Found npm here and pnpm in AGENTS.md:5.",
  };
  assert.equal(compare([finding], [moved]).existing, 1);
  assert.equal(
    compare([finding], [{ ...moved, file: "OTHER.md" }]).existing,
    0,
  );
});
