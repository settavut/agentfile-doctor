import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fixture } from "./fixture.mjs";

function run(...args) {
  return spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../dist/cli.js", import.meta.url)), ...args],
    { encoding: "utf8" },
  );
}
test("help, version and usage errors", () => {
  for (const flag of ["-h", "--help"]) {
    const help = run(flag);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /--max-tokens/);
    assert.match(help.stdout, /^Examples$/m);
    assert.match(help.stdout, /^ +agentfile-doctor \.$/m);
    assert.match(help.stdout, /^ +agentfile-doctor explain missing-script$/m);
  }
  assert.match(run("--version").stdout, /^\d+\.\d+\.\d+/);
  for (const args of [
    ["--bad"],
    ["--max-tokens", "0"],
    ["a", "b"],
    ["no-such-directory"],
  ]) {
    const r = run(...args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /agentfile-doctor/);
  }
});
test("JSON, strict mode, exit codes and human output", (t) => {
  const { root, put, cleanup } = fixture({
    "AGENTS.md": "Use `pnpm run test`",
    "package.json": { scripts: { test: "" }, packageManager: "npm@11" },
  });
  t.after(cleanup);
  const result = run(root, "--json");
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).warnings, 1);
  assert.equal(run("--strict", root).status, 1);
  put("AGENTS.md", "@missing.md");
  const err = run(root);
  assert.equal(err.status, 1);
  assert.match(err.stdout, /AGENTS.md:1  missing-file/);
  assert.doesNotMatch(err.stdout, /\x1b/);
});
