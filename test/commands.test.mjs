import { test } from "node:test";
import assert from "node:assert/strict";
import { audit } from "../dist/audit.js";
import { fixture } from "./fixture.mjs";

function check(t, files, commands) {
  const { root, cleanup } = fixture({
    ...files,
    "AGENTS.md": commands.map((c) => "`" + c + "`").join("\n"),
  });
  t.after(cleanup);
  return audit(root).findings.map((f) => [f.line, f.rule]);
}

test("PHP, Composer and Laravel use declared scripts and local paths", (t) => {
  assert.deepEqual(
    check(
      t,
      { "composer.json": { scripts: { test: "secret" } }, artisan: "php" },
      [
        "php artisan test",
        "composer run test",
        "composer run-script nope",
        "php scripts/gone.php",
      ],
    ),
    [
      [3, "missing-composer-target"],
      [4, "missing-command-path"],
    ],
  );
  assert.deepEqual(check(t, {}, ["php artisan migrate"]), [
    [1, "missing-command-path"],
  ]);
});

test("Python, pytest and Go paths skip modules and remote package names", (t) => {
  assert.deepEqual(
    check(t, { "test/x.py": "", "cmd/main.go": "" }, [
      "python3 test/x.py",
      "python bad.py",
      "python -m pytest test/x.py::test_x",
      "pytest gone.py",
      "go test ./cmd/...",
      "go build ./gone/...",
      "go run cmd/main.go",
      "go test example.org/remote",
      "python -m package",
    ]),
    [
      [2, "missing-command-path"],
      [4, "missing-command-path"],
      [6, "missing-command-path"],
    ],
  );
});

test("checks Make targets and Compose services without executing recipes", (t) => {
  assert.deepEqual(
    check(
      t,
      {
        Makefile: "build test:\n\t@echo secret\n",
        "compose.yaml": "services:\n  api:\n    image: example\n",
      },
      [
        "make build test",
        "make gone",
        "docker compose up -d api",
        "docker-compose exec -T api sh",
        "docker compose logs gone",
        "docker build -f gone.Dockerfile .",
      ],
    ),
    [
      [2, "missing-make-target"],
      [5, "missing-compose-target"],
      [6, "missing-command-path"],
    ],
  );
});

test("nested manifests win, dynamic Makefiles are skipped and parser output stays private", (t) => {
  const { root, cleanup } = fixture({
    Makefile: "base:\n",
    "services/Makefile": "include variables.mk\n",
    "services/AGENTS.md":
      "`make unknown`\n`composer run test`\n`docker compose up db`",
    "composer.json": { scripts: { base: "" } },
    "services/composer.json": { scripts: { test: "ok" } },
    "services/compose.yaml": "secrets: [hidden",
  });
  t.after(cleanup);
  const r = audit(root);
  assert.deepEqual(
    r.findings.map((f) => f.rule),
    ["invalid-command-manifest"],
  );
  assert.doesNotMatch(JSON.stringify(r), /hidden/);
});
