import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { audit } from "../dist/audit.js";
import { inspect } from "../dist/context.js";
import { sync } from "../dist/sync.js";
import { fixture } from "./fixture.mjs";

function setup(t, files) {
  const project = fixture(files);
  t.after(project.cleanup);
  const run = (command, ...args) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../dist/cli.js", import.meta.url)),
        command,
        project.root,
        ...args,
      ],
      { encoding: "utf8" },
    );
  return {
    ...project,
    run,
    read: (file) => readFileSync(join(project.root, file), "utf8"),
  };
}
const paths = (report) => report.selected.map((s) => s.file);

test("Codex picks nearest override per directory, excludes siblings and estimates repeated tokens", (t) => {
  const line = "Always verify the development build.";
  const { root } = setup(t, {
    "AGENTS.md": "# Guide\n" + line,
    "api/AGENTS.md": "Never use ignored.",
    "api/AGENTS.override.md":
      "- " + line + "\n- Never verify the development build.",
    "api/src/app.ts": "",
    "web/AGENTS.md": "Never verify the development build.",
  });
  const report = inspect(root, "codex", "api/src/app.ts", 8000);
  assert.deepEqual(paths(report), ["AGENTS.md", "api/AGENTS.override.md"]);
  assert.equal(report.skipped[0].file, "api/AGENTS.md");
  assert.equal(report.duplicates.length, 1);
  assert.equal(report.duplicates[0].original.line, 2);
  assert.equal(report.duplicates[0].line, 1);
  assert.equal(report.estimatedSavings, 9);
  assert.equal(report.optimizedTokens, report.estimatedTokens - 9);
  assert.deepEqual(
    report.findings.map((f) => f.rule),
    ["instruction-conflict"],
  );
  assert.match(report.findings[0].message, /AGENTS.md:2/);
  const all = audit(root).findings;
  assert.deepEqual(
    all.map((f) => [f.file, f.line, f.rule]),
    [["api/AGENTS.override.md", 2, "instruction-conflict"]],
  );
  assert.match(all[0].message, /api\/AGENTS\.override\.md:1/);
});

test("Codex checks the combined byte cap and skips empty overrides", (t) => {
  const { root } = setup(t, {
    "AGENTS.md": "a".repeat(32765),
    "AGENTS.override.md": "  ",
    "app/AGENTS.md": "กกก",
    "app/src/AGENTS.md": "more",
  });
  const r = inspect(root, "codex", "app/src", 9000);
  assert.equal(r.estimatedTokens, 8192);
  assert.equal(r.selected[1].bytes, 3);
  assert.equal(r.skipped.length, 2);
  assert.equal(r.findings[0].rule, "context-truncated");
});

test("path filters, default Claude fallback and optional Cursor rules", (t) => {
  const { root, put } = setup(t, {
    "AGENTS.md": "base",
    "api/AGENTS.md": "local",
    "api/a.ts": "",
    ".github/copilot-instructions.md": "github",
    ".github/instructions/api.instructions.md":
      '---\napplyTo: "api/**/*.ts"\n---\nserver',
    ".cursor/rules/always.mdc": "---\nalwaysApply: true\n---\nbase",
    ".cursor/rules/ts.mdc": '---\nglobs: "**/*.{js,ts}"\n---\nTypeScript',
    ".cursor/rules/manual.mdc": "---\nalwaysApply: false\n---\nmanual",
    ".claude/rules/test.md": '---\npaths:\n  - "**/*.test.ts"\n---\ntests',
  });
  const selected = (agent) => paths(inspect(root, agent, "api/a.ts", 8000));
  assert.deepEqual(selected("claude"), ["AGENTS.md", "api/AGENTS.md"]);
  put("CLAUDE.md", "Project rules.");
  assert.deepEqual(selected("claude"), ["CLAUDE.md"]);
  assert.deepEqual(selected("copilot"), [
    ".github/copilot-instructions.md",
    ".github/instructions/api.instructions.md",
    "api/AGENTS.md",
  ]);
  assert.deepEqual(selected("cursor"), [
    ".cursor/rules/always.mdc",
    ".cursor/rules/ts.mdc",
    "AGENTS.md",
    "api/AGENTS.md",
  ]);
  assert.deepEqual(paths(inspect(root, "cursor", "api", 8000)), [
    ".cursor/rules/always.mdc",
    "AGENTS.md",
    "api/AGENTS.md",
  ]);
});

test("imports are scoped, recursive, cycle-safe and ignore code examples", (t) => {
  const { root } = setup(t, {
    "GEMINI.md": "@docs/notes.md\n`@private.md`",
    "docs/notes.md": "@../GEMINI.md\n@next.md",
    "docs/next.md": "ok",
    "private.md": "secret",
  });
  assert.deepEqual(paths(inspect(root, "gemini", ".", 8000)), [
    "GEMINI.md",
    "docs/notes.md",
    "docs/next.md",
  ]);
  assert.throws(() => inspect(root, "gemini", "..", 8000), /inside/);
});

test("policy checks skip code and distinguish positive and negative instructions", (t) => {
  const { root } = setup(t, {
    "AGENTS.md":
      "Always use pnpm.\n- You must run tests.\n- Keep secrets private.\n\n```md\nNever keep secrets private.\n```",
    "CLAUDE.md": "Use npm.\nDo not run tests.\nAlways keep secrets private.",
  });
  const r = audit(root);
  assert.deepEqual(
    r.findings.map((f) => [f.rule, f.line]),
    [
      ["instruction-conflict", 1],
      ["instruction-conflict", 2],
    ],
  );
  assert.doesNotMatch(JSON.stringify(r), /private|must run tests/);
});

test("sync rebases nested links, includes all profiles, checks content and blocks manual edits", (t) => {
  const { root, put, read } = setup(t, {
    "team.md":
      "# Shared\nRead [how](docs/x.md#test) @docs/x.md and ![x](icon.png).\n`@example.md`",
    "docs/x.md": "ok",
    "icon.png": "",
  });
  const go = (write) => sync(root, "team.md", undefined, write);
  assert.equal(go(false).plans.length, 5);
  assert.equal(existsSync(join(root, "CLAUDE.md")), false);
  assert.equal(go(true).written.length, 5);
  assert.equal(go(true).written.length, 0);
  assert.match(read(".cursor/rules/agent-doctor.mdc"), /alwaysApply: true/);
  assert.match(read(".github/copilot-instructions.md"), /@\.\.\/docs\/x.md/);
  assert.deepEqual(audit(root).findings, []);
  put("team.md", "Updated.");
  assert.equal(go(true).written.length, 5);
  assert.match(read("CLAUDE.md"), /^Updated\./);
  put("CLAUDE.md", read("CLAUDE.md") + "manual edit");
  put("team.md", "New version.");
  const r = go(true);
  assert.equal(r.blocked, true);
  assert.equal(r.written.length, 0);
  assert.match(read("CLAUDE.md"), /manual edit$/);
  assert.match(read("AGENTS.md"), /^Updated\./);
  assert.doesNotMatch(JSON.stringify(r), /manual edit|New version/);
});

test(
  "sync refuses symlink parents and non-project sources before writing",
  { skip: process.platform === "win32" },
  (t) => {
    const { root } = setup(t, { "AGENTS.md": "shared" });
    const outside = setup(t, {});
    symlinkSync(outside.root, join(root, ".github"), "dir");
    assert.throws(() => sync(root, "AGENTS.md", undefined, true), /symlinks/);
    assert.throws(() => sync(root, "../secret.md", undefined, true), /root/);
    assert.equal(existsSync(join(root, "CLAUDE.md")), false);
    assert.equal(
      existsSync(join(outside.root, "copilot-instructions.md")),
      false,
    );
  },
);

test("CLI previews, detects drift, writes one profile and applies strict inspection", (t) => {
  const { root, run } = setup(t, {
    "AGENTS.md": "Always use pnpm.\nAlways use pnpm.",
  });
  assert.equal(run("sync").status, 0);
  assert.equal(run("sync", "--check").status, 1);
  assert.equal(existsSync(join(root, "CLAUDE.md")), false);
  assert.deepEqual(
    JSON.parse(run("sync", "--agent", "claude", "--write", "--json").stdout)
      .written,
    ["CLAUDE.md"],
  );
  assert.equal(run("sync", "--agent", "claude", "--check").status, 0);
  assert.equal(run("sync", "--check", "--write").status, 2);
  assert.equal(run("inspect", "--agent", "invalid").status, 2);
  assert.equal(run("inspect", "--target", "not-here").status, 2);
  assert.equal(run("inspect", "--strict").status, 1);
  const report = run("optimize", "--agent", "claude", "--json");
  assert.equal(report.status, 0);
  assert.ok(JSON.parse(report.stdout).estimatedSavings > 0);
  assert.equal(JSON.parse(report.stdout).recommendations[0].line, 2);
  assert.match(run("optimize").stdout, /After removing duplicates/);
});

test("inspection isolates unrelated packages and ignores examples in token savings", (t) => {
  const { root } = setup(t, {
    "sub/package.json": "bad",
    "AGENTS.md":
      "# Heading\n\n```md\nAlways run tests.\nAlways run tests.\n```",
  });
  const r = inspect(root, "codex", ".", 8000);
  assert.equal(r.estimatedSavings, 0);
  assert.deepEqual(r.findings, []);
  assert.equal(audit(root).findings[0].rule, "invalid-manifest");
});

test("a hand-written destination or a file in place of a directory prevents writes", (t) => {
  const { root, put, read } = setup(t, {
    "AGENTS.md": "new content",
    "GEMINI.md": "preserve",
  });
  assert.equal(sync(root, "AGENTS.md", undefined, true).blocked, true);
  assert.equal(read("GEMINI.md"), "preserve");
  put(".github", "not a directory");
  assert.throws(() => sync(root, "AGENTS.md", undefined, true), /directory/);
  assert.equal(existsSync(join(root, "CLAUDE.md")), false);
});
