import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { audit } from "../dist/audit.js";
import { inspect } from "../dist/context.js";
import { generate } from "../dist/generate.js";
import { scanWorkspace } from "../dist/workspace.js";
import { htmlReport } from "../dist/html.js";
import { fixture } from "./fixture.mjs";

function setup(t, files = {}) {
  const p = fixture(files);
  t.after(p.cleanup);
  return {
    ...p,
    run: (...args) =>
      spawnSync(
        process.execPath,
        [fileURLToPath(new URL("../dist/cli.js", import.meta.url)), ...args],
        { cwd: p.root, encoding: "utf8" },
      ),
  };
}
test("deep reading is opt-in, recursive, local, relative, and counted once", (t) => {
  const { root } = setup(t, {
    "AGENTS.md":
      "Refer to `docs/guide.md`. See root.md.\n\n[again](docs/guide.md#x)\n\n```\nskip.md\n```",
    "docs/guide.md":
      "@../root.md\n[go](a%20b.md)\n[site](https://example.com/doc.md)",
    "docs/a b.md": "@../AGENTS.md",
    "root.md": "ok",
    "skip.md": "private",
  });
  const plain = audit(root),
    r = audit(root, { deep: true });
  assert.equal(plain.references, undefined);
  assert.equal(plain.estimatedTokens, r.estimatedTokens);
  assert.deepEqual(
    r.references.files.map((f) => f.file),
    ["docs/guide.md", "root.md", "docs/a b.md"],
  );
  assert.equal(r.references.files[2].depth, 2);
  assert.equal(r.references.limited, false);
  assert.equal(
    r.references.additionalTokens,
    Math.ceil(
      r.references.files.reduce(
        (n, f) => n + readFileSync(join(root, f.file)).length,
        0,
      ) / 4,
    ),
  );
});
test("deep profile excludes imported documents from additional reading", (t) => {
  const { root } = setup(t, {
    "CLAUDE.md": "@AGENTS.md",
    "AGENTS.md": "See docs.md",
    "docs.md": "Help",
  });
  const r = inspect(root, "claude", ".", 8000, true);
  assert.deepEqual(
    r.selected.map((d) => d.file),
    ["CLAUDE.md", "AGENTS.md"],
  );
  assert.deepEqual(
    r.references.files.map((d) => d.file),
    ["docs.md"],
  );
});
test(
  "deep reading respects size limits and skips symlinks",
  { skip: process.platform === "win32" },
  (t) => {
    const { root } = setup(t, {
      "AGENTS.md": "big.md link.md",
      "big.md": "a".repeat(1024 * 1024 + 1),
    });
    const other = setup(t, { "external.md": "not in scope" });
    symlinkSync(join(other.root, "external.md"), join(root, "link.md"));
    const r = audit(root, { deep: true });
    assert.equal(r.references.limited, true);
    assert.equal(r.references.files.length, 0);
  },
);
test("coverage differentiates missing, empty, scoped, unverified and verified guides", (t) => {
  const { root, put } = setup(t);
  assert.equal(audit(root).score, null);
  put("AGENTS.md", "  ");
  assert.equal(audit(root).score, null);
  put("sub/AGENTS.md", "hello");
  assert.equal(audit(root).score, 70);
  put("AGENTS.md", "Run tests.");
  assert.equal(audit(root).score, 80);
  put("AGENTS.md", "Read [notes](notes.md)");
  put("notes.md", "ok");
  assert.equal(audit(root).score, 100);
  assert.equal(audit(root).coverage.verified, 1);
});
test("Cargo validates globs, exclusions, local members, package selectors and child commands", (t) => {
  const { root } = setup(t, {
    "Cargo.toml":
      '[workspace]\nmembers=["crates/*","missing"]\nexclude=["crates/old"]',
    "crates/app/Cargo.toml": '[package]\nname="app"',
    "crates/old/Cargo.toml": '[package]\nname="old"',
    "AGENTS.md": [
      "cargo check -p app",
      "cargo run -p app -- -p unknown",
      "cargo test --package=old",
      "cargo clippy --package lost",
      "cargo test --manifest-path=gone/Cargo.toml",
      "cargo +nightly build --manifest-path crates/app/Cargo.toml -p app",
    ]
      .map((s) => "`" + s + "`")
      .join("\n"),
    "crates/app/AGENTS.md": "`cargo test --package app`",
  });
  const r = audit(root);
  assert.deepEqual(r.cargo, { workspaces: 1, packages: 2 });
  assert.deepEqual(
    r.findings.map((f) => [f.rule, f.line]),
    [
      ["missing-cargo-package", 3],
      ["missing-cargo-package", 4],
      ["missing-cargo-manifest", 5],
      ["missing-cargo-member", 1],
    ],
  );
});
test("invalid Cargo input is never printed, copied or executed", (t) => {
  const { root } = setup(t, { "Cargo.toml": "[package]\nname = privatevalue" });
  const r = audit(root);
  assert.ok(r.findings.some((f) => f.rule === "invalid-cargo"));
  assert.doesNotMatch(JSON.stringify(r), /privatevalue/);
  assert.throws(() => generate(root, true), /manifest/);
  assert.equal(existsSync(join(root, "AGENTS.md")), false);
});
test("generator previews monorepo commands, writes exclusively and self-audits", (t) => {
  const { root, run } = setup(t, {
    "README.md": "secret prose",
    "web/package.json": {
      packageManager: "pnpm@10",
      scripts: { test: "dangerous script", other: "secret" },
    },
    "web/nuxt.config.ts": "",
    "api/artisan": "",
    "tools/go.mod": "",
    "python/pytest.ini": "",
    "compose.yml": "services: {}",
    "desktop/Cargo.toml": "[workspace]\nmembers=[]",
  });
  const preview = run("generate", "--json");
  const result = JSON.parse(preview.stdout);
  assert.equal(preview.status, 0);
  assert.equal(result.written, false);
  assert.equal(existsSync(join(root, "AGENTS.md")), false);
  assert.doesNotMatch(preview.stdout, /secret|dangerous/);
  for (const s of [
    "cd web\npnpm install\npnpm run test",
    "cargo test --workspace",
    "php artisan test",
    "python -m pytest",
    "go test ./...",
    "docker compose config --quiet",
    "Nuxt",
  ])
    assert.ok(result.text.includes(s), s);
  assert.equal(run("generate", "--write").status, 0);
  assert.deepEqual(audit(root).findings, []);
  assert.equal(run("generate", "--write").status, 2);
  assert.equal(readFileSync(join(root, "AGENTS.md"), "utf8"), result.text);
});
test("workspace groups nested packages, deduplicates roots and ignores worktrees and output", (t) => {
  const { root } = setup(t, {
    "suite/web/.git/HEAD": "",
    "suite/web/packages/app/package.json": {},
    "suite/web/AGENTS.md": "ok",
    "other/main.py": "",
    "node_modules/noise/package.json": {},
    ".worktrees/copy/AGENTS.md": "",
    "dist/mirror/AGENTS.md": "",
  });
  const rows = scanWorkspace([root, join(root, "suite/web")], false, 8000);
  assert.deepEqual(
    rows.map((r) => r.name),
    ["other", "suite/web"],
  );
  assert.deepEqual(rows[0].report.stack, ["Python"]);
});
test("reports encode untrusted filenames and omit instruction bodies and server values", (t) => {
  const { root } = setup(t, {
    "AGENTS.md": "private example\n[bad](bad%3Cscript%3E.md)",
    ".mcp.json": { mcpServers: { demo: { command: "hidden-value" } } },
  });
  const html = htmlReport([
    { name: "</script><img src=x>", report: audit(root) },
  ]);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /private example|hidden-value|<img src=x>/);
  assert.match(html, /Content-Security-Policy/);
  assert.equal(html.match(/<script>/g).length, 1);
});
test("CLI saves an exclusive offline report even when the scan fails", (t) => {
  const { root, run } = setup(t, {
    "app/AGENTS.md": "notes.md",
    "app/notes.md": "ok",
    "another/package.json": {},
  });
  const args = ["workspace", "--deep", "--json", "--html", "report.html"];
  const result = run(...args);
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).summary.unscored, 1);
  const report = readFileSync(join(root, "report.html"), "utf8");
  assert.match(report, /notes.md/);
  assert.equal(run(...args).status, 2);
  assert.equal(run("workspace", "--html", "AGENTS.md").status, 2);
  assert.equal(existsSync(join(root, "another", "AGENTS.md")), false);
});

test("Python scripts get local links without assuming a test runner", (t) => {
  const { root } = setup(t, {
    "main.py": "private code",
    "tools.py": "private code",
  });
  const draft = generate(root, true);
  assert.match(draft.text, /\[main.py\]\(main.py\)/);
  assert.doesNotMatch(draft.text, /private code|pytest/);
  assert.equal(audit(root).coverage.verified, 2);
});

test("exclusive report creation and strict workspace warnings are independent", (t) => {
  const { run } = setup(t, {
    "app/AGENTS.md": "Always use npm.\nNever use npm.",
  });
  assert.equal(run("workspace").status, 0);
  assert.equal(run("workspace", "--strict").status, 1);
  assert.equal(run("workspace", "--fix").status, 2);
});
