import { test } from "node:test";
import assert from "node:assert/strict";
import { measure } from "../benchmark/measure.mjs";

test("reference study checks local occurrences against exact Git paths", () => {
  const result = measure(
    [
      "[tracked](./docs/a%20b.md#notes)",
      "[wrong case](docs/A%20b.md)",
      "[self](AGENTS.md) [heading](#title) [web](https://example.com)",
      "[outside](../private.md) [folder](docs/)",
      "@docs/removed.md",
      "![image](gone.png?query) [again](gone.png)",
      "Run `npm run release`.",
    ].join("\n"),
    () => [
      { path: "docs", mode: "040000" },
      { path: "docs/a b.md", mode: "100644" },
    ],
  );
  assert.equal(result.checked, 6);
  assert.deepEqual(result.missingLines, [2, 5, 6, 6]);
  assert.equal(result.skipped, 0);
  assert.doesNotMatch(JSON.stringify(result), /release|private|gone|removed/);
});

test("reference study excludes links through symlinks and submodules", () => {
  const result = measure(
    "[symlink](manual/index.md) [module](lib/help) [ok](doc.md)",
    () => [
      { path: "manual", mode: "120000" },
      { path: "lib", mode: "160000" },
      { path: "doc.md", mode: "100644" },
    ],
  );
  assert.equal(result.skipped, 2);
  assert.equal(result.checked, 1);
  assert.deepEqual(result.missingLines, []);
});

test("empty guides and guides without candidates need no Git lookups", () => {
  const unexpected = () => assert.fail("Unexpected tree lookup");
  assert.deepEqual(measure("  \n", unexpected), { status: "empty" });
  const guide = measure("Use [web](https://example.com).", unexpected);
  assert.equal(guide.status, "guide");
  assert.equal(guide.checked, 0);
});

test("removing a tracked target flags every occurrence in the control", () => {
  const text = "[notes](docs/guide.md)\n@docs/guide.md";
  const present = measure(text, () => [
    { path: "docs/guide.md", mode: "100644" },
  ]);
  const removed = measure(text, () => []);
  assert.equal(present.checked, 2);
  assert.deepEqual(present.missingLines, []);
  assert.deepEqual(removed.missingLines, [1, 2]);
});
