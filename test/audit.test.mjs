import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { audit } from "../dist/audit.js";
import { fixture } from "./fixture.mjs";

function setup(t, files) {
  const project = fixture(files);
  t.after(project.cleanup);
  return project;
}
const rules = (r) => r.findings.map((f) => f.rule);

test("read-only by default, --fix generates root commands once", (t) => {
  const { root, put } = setup(t, {
    "package.json": {
      scripts: { build: "touch dangerous", test: "exit 1", "do-other": "abc" },
    },
    "pnpm-lock.yaml": "",
  });
  const path = join(root, "AGENTS.md");
  assert.deepEqual(rules(audit(root)), ["no-instructions"]);
  assert.equal(existsSync(path), false);
  const report = audit(root, { fix: true });
  assert.equal(report.score, 100);
  assert.deepEqual(report.created, ["AGENTS.md"]);
  assert.match(readFileSync(path, "utf8"), /pnpm run build/);
  assert.doesNotMatch(readFileSync(path, "utf8"), /dangerous|do-other/);
  put("AGENTS.md", "My own work");
  assert.deepEqual(audit(root, { fix: true }).created, []);
  assert.equal(readFileSync(path, "utf8"), "My own work");
});

test("resolves the nearest package, even for hidden instruction folders", (t) => {
  const { root } = setup(t, {
    "AGENTS.md": "Use `npm run outer`.",
    "package.json": { scripts: { outer: "" }, packageManager: "npm@11" },
    "apps/ui/package.json": {
      scripts: { inner: "" },
      packageManager: "yarn@4",
    },
    "apps/ui/.cursor/rules/ui.mdc": "Use `yarn run inner`.",
    "apps/ui/.github/copilot-instructions.md": "`yarn run outer`",
    "apps/ui/src/AGENTS.override.md": "`yarn run inner`",
    "apps/ui/.claude/rules/nested/ui.md": "`yarn run inner`",
    "node_modules/bad/AGENTS.md": "@missing.md",
    "dist/AGENTS.md": "@missing.md",
  });
  const report = audit(root);
  assert.equal(report.instructions.length, 5);
  assert.deepEqual(rules(report), ["missing-script"]);
  assert.equal(
    report.findings[0].file,
    "apps/ui/.github/copilot-instructions.md",
  );
});

test("tracks links, imports, escaped spaces and headings with source positions", (t) => {
  const { root } = setup(t, {
    "docs/a b.md": "ok",
    "sub/CLAUDE.md": [
      "[ok](../docs/a%20b.md#heading) [heading](#foo) [web](https://example.com) [mail](mailto:user@example.com)",
      "@../docs/missing.md",
      "`@ignore.md`",
      "![missing](pic.png?x=y)",
      "[bad](bad%ZZ)",
    ].join("\n"),
  });
  const r = audit(root);
  assert.deepEqual(
    r.findings.map((f) => [f.line, f.rule]),
    [
      [2, "missing-file"],
      [4, "missing-file"],
      [5, "invalid-link"],
    ],
  );
});

test("checks shell examples without running them or checking other languages", (t) => {
  const { root } = setup(t, {
    "package.json": { scripts: { test: "" } },
    "GEMINI.md": [
      "```bash",
      "$ rtk npm run test",
      "npm run missing",
      "touch oops",
      "cd other",
      "npm run skipped",
      "```",
      "```js",
      "npm run skip",
      "```",
      "Use `npm run test`.",
    ].join("\n"),
  });
  const r = audit(root);
  assert.deepEqual(rules(r), ["missing-script"]);
  assert.equal(r.findings[0].line, 3);
  assert.equal(existsSync(join(root, "oops")), false);
});

test("warns about conflicts between tools if no manager is declared", (t) => {
  const { root } = setup(t, {
    "AGENTS.md": "`npm install`",
    "CLAUDE.md": "`pnpm install`",
  });
  const report = audit(root);
  assert.deepEqual(rules(report), ["mixed-managers"]);
  assert.match(report.findings[0].message, /AGENTS.md:1/);
});

test("budget, empty files and malformed manifest are reported", (t) => {
  const { root } = setup(t, {
    "AGENTS.md": " ",
    "CLAUDE.md": "12345678",
    "package.json": "not-json",
  });
  const r = audit(root, { maxTokens: 1 });
  assert.deepEqual(rules(r), [
    "empty-instructions",
    "context-budget",
    "invalid-manifest",
  ]);
  assert.equal(r.estimatedTokens, 3);
  assert.equal(r.score, 75);
});

test("MCP comparison accepts JSONC, isolates scopes and omits secret values", (t) => {
  const { root } = setup(t, {
    "AGENTS.md": "ok",
    ".mcp.json":
      '{"mcpServers":{"db":{"command":"app","env":{"KEY":"secret-A"}}}}',
    ".vscode/mcp.json":
      '// comment\n{"servers":{\n"db":{"command":"app","env":{"KEY":"secret-B"}},}}',
    ".cursor/mcp.json": {
      mcpServers: { db: { env: { KEY: "secret-A" }, command: "app" } },
    },
    "sub/.mcp.json": {
      mcpServers: { db: { url: "https://example.com/secret-C" } },
    },
    ".gemini/settings.json": { theme: "dark" },
  });
  const r = audit(root);
  assert.equal(r.servers, 4);
  assert.deepEqual(rules(r), ["mcp-drift"]);
  assert.equal(r.findings[0].line, 3);
  assert.doesNotMatch(JSON.stringify(r), /secret-/);
});

test("malformed config, missing map, invalid args and duplicates", (t) => {
  const { root } = setup(t, {
    "AGENTS.md": "ok",
    ".cursor/mcp.json": {},
    ".gemini/settings.json": '{"token":"hidden",',
    ".vscode/mcp.json": { servers: { a: { command: "x", args: [true] } } },
    ".mcp.json": '{"mcpServers":{"a":{"url":"a"},"a":{"url":"b"}}}',
  });
  const r = audit(root);
  assert.deepEqual(rules(r), Array(4).fill("invalid-mcp"));
  assert.doesNotMatch(JSON.stringify(r), /hidden/);
});

test(
  "symlink directories are never traversed and outside references are skipped",
  { skip: process.platform === "win32" },
  (t) => {
    const outside = setup(t, { "AGENTS.md": "@absent.md" });
    const { root } = setup(t, {
      "AGENTS.md": "[skip](external/AGENTS.md) [outside](../elsewhere.md)",
    });
    symlinkSync(outside.root, join(root, "external"), "dir");
    assert.deepEqual(rules(audit(root)), ["unchecked-link", "unchecked-link"]);
  },
);

test(
  "--fix refuses an existing symlink",
  { skip: process.platform === "win32" },
  (t) => {
    const { root } = setup(t, { "notes.md": "untouched" });
    symlinkSync("notes.md", join(root, "AGENTS.md"));
    assert.throws(() => audit(root, { fix: true }), { code: "EEXIST" });
    assert.equal(readFileSync(join(root, "notes.md"), "utf8"), "untouched");
  },
);

test("Codex TOML compares cleanly with equivalent JSON and keeps parse details private", (t) => {
  const { root, put } = setup(t, {
    "AGENTS.md": "ok",
    ".codex/config.toml":
      'model = "demo"\n[mcp_servers.docs]\ncommand = "docs"\nargs = ["--one"]',
    ".mcp.json": { mcpServers: { docs: { command: "docs", args: ["--one"] } } },
  });
  const r = audit(root);
  assert.equal(r.servers, 2);
  assert.deepEqual(r.findings, []);
  put(".codex/config.toml", 'model = "demo"\n[mcp_servers.docs]\nargs = [1]');
  assert.equal(audit(root).findings[0].line, 2);
  put(".codex/config.toml", 'model = "demo"\npassword = badsecret');
  const failure = audit(root);
  assert.deepEqual(rules(failure), ["invalid-mcp"]);
  assert.doesNotMatch(JSON.stringify(failure), /badsecret/);
});
