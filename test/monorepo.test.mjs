import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { audit } from "../dist/audit.js";
import { fixture } from "./fixture.mjs";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

test("nested guide referencing a root-orchestrated script warns with ancestor-script instead of missing-script", () => {
  const project = fixture({
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "package.json": {
      name: "monorepo-root",
      packageManager: "pnpm@10.0.0",
      scripts: {
        "test:e2e": "playwright test",
        "typecheck:all": "tsc --noEmit",
      },
    },
    "packages/web/package.json": {
      name: "web",
      scripts: {
        lint: "eslint .",
        dev: "next dev",
      },
    },
    "packages/web/AGENTS.md": [
      "# Web app",
      "",
      "Run `pnpm lint` locally.",
      "Run `pnpm test:e2e` and `pnpm run typecheck:all` from the repo root.",
      "Run `pnpm run deleted:script`.",
    ].join("\n"),
  });
  try {
    const report = audit(project.root);
    assert.deepEqual(
      report.findings.map((f) => [f.line, f.severity, f.rule]),
      [
        [4, "warning", "ancestor-script"],
        [4, "warning", "ancestor-script"],
        [5, "error", "missing-script"],
      ],
    );
    assert.match(
      report.findings[0].message,
      /not in packages\/web\/package\.json, but is defined in package\.json/,
    );
    assert.equal(report.errors, 1);
    assert.equal(report.warnings, 2);

    // Users can silence ancestor-script in .agentdoctor.json while keeping missing-script as error.
    project.put(".agentdoctor.json", {
      rules: { "ancestor-script": "off" },
    });
    const configured = audit(project.root);
    assert.deepEqual(
      configured.findings.map((f) => [f.line, f.severity, f.rule]),
      [[5, "error", "missing-script"]],
    );
  } finally {
    project.cleanup();
  }
});

test("explicit directory flags and cd ../.. resolve root and sibling package manifests accurately", () => {
  const project = fixture({
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "package.json": {
      packageManager: "pnpm@10.0.0",
      scripts: { "test:e2e": "playwright test" },
    },
    "packages/web/package.json": {
      name: "@acme/web",
      scripts: { lint: "eslint .", dev: "next dev" },
    },
    "packages/web/AGENTS.md": [
      "# Web app",
      "",
      "Run `pnpm -C ../.. test:e2e` or `pnpm --dir ../.. run test:e2e`.",
      "",
      "```sh",
      "cd ../..",
      "pnpm test:e2e",
      "```",
    ].join("\n"),
  });
  try {
    const report = audit(project.root);
    assert.deepEqual(report.findings, []);
    assert.equal(report.coverage.verified >= 3, true);
    assert.equal(report.score, 70); // scoped guide without root AGENTS.md has ceiling 70

    // Missing script in explicit target directory is still caught as missing-script.
    project.put(
      "packages/web/AGENTS.md",
      "Run `pnpm -C ../.. run not:there` and `pnpm -C ../missing lint`.\n",
    );
    const bad = audit(project.root);
    assert.deepEqual(
      bad.findings.map((f) => [f.severity, f.rule]),
      [
        ["error", "missing-script"],
        ["warning", "missing-command-path"],
      ],
    );
  } finally {
    project.cleanup();
  }
});

test("workspace filter flags and npm/yarn/bun directory flags resolve targeted packages cleanly", () => {
  const project = fixture({
    "package.json": {
      workspaces: ["packages/*"],
      scripts: { "test:e2e": "playwright test" },
    },
    "packages/web/package.json": {
      name: "@acme/web",
      scripts: { lint: "eslint .", build: "next build" },
    },
    "AGENTS.md": [
      "# Monorepo",
      "",
      "Run `pnpm --filter web lint` and `pnpm --filter @acme/web build`.",
      "Run `npm run lint -w packages/web` and `npm --prefix packages/web run build`.",
      "Run `yarn workspace @acme/web lint` and `yarn --cwd packages/web build`.",
      "Run `bun --cwd packages/web run lint` and `pnpm --filter ./packages/* lint`.",
      "Builtins like `pnpm dlx prettier`, `pnpm store prune`, and `bun build src/index.ts` are ignored.",
    ].join("\n"),
  });
  try {
    const report = audit(project.root);
    assert.deepEqual(report.findings, []);
    assert.equal(report.score, 100);

    // Targeted filter referencing a missing script still fails.
    project.put("AGENTS.md", "Run `pnpm --filter web missing:cmd`.\n");
    const bad = audit(project.root);
    assert.deepEqual(
      bad.findings.map((f) => f.rule),
      ["missing-script"],
    );
  } finally {
    project.cleanup();
  }
});

test("explain documents ancestor-script", () => {
  const res = spawnSync(process.execPath, [cli, "explain", "ancestor-script"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /ancestor-script/);
  assert.match(res.stdout, /warning \(default\)/);
});
