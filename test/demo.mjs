import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fixture } from "./fixture.mjs";

const project = fixture({
  "package.json": {
    packageManager: "pnpm@10.0.0",
    scripts: { test: "node --test" },
  },
  "AGENTS.md": "# Storefront\n\nRun `npm run test:unit`.\n",
  "CLAUDE.md": "# Storefront\n\nRead [checkout notes](docs/checkout.md).\n",
  ".mcp.json": { mcpServers: { docs: { command: "docs-mcp" } } },
});
function show(expected, ...args) {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../dist/cli.js", import.meta.url)), ...args],
    {
      stdio: "inherit",
      cwd: project.root,
      env: { ...process.env, GITHUB_WORKSPACE: project.root },
    },
  );
  if (result.status !== expected)
    throw new Error("Unexpected demo exit status");
}
try {
  console.log("Before editing the sample project\n");
  show(1);
  console.log("\nSave the initial report, then simulate a pull request\n");
  show(0, "--save-baseline", "before.json");
  project.put(
    "AGENTS.md",
    "# Storefront\n\nRun `pnpm run test`. See [deploy notes](deploy.md).\n",
  );
  show(1, "--baseline", "before.json");
  project.put("AGENTS.md", "# Storefront\n\nRun `pnpm run test`.\n");
  project.put("docs/checkout.md", "# Checkout notes\n");
  console.log("\nAfter updating the command and restoring the guide\n");
  show(0, "--baseline", "before.json", "--strict");
  show(0);
  console.log("\nCompare instructions across directories\n");
  project.put(
    "AGENTS.md",
    "# Storefront\n\nAlways run tests before submitting.\nAlways use pnpm.\n",
  );
  project.put(
    "api/AGENTS.md",
    "Always run tests before submitting.\nNever use pnpm.\n",
  );
  show(0, "inspect", "--agent", "codex", "--target", "api");
  show(0, "optimize", "--target", "api");
  console.log(
    "\nPreview and apply a Gemini sync inside this temporary project\n",
  );
  show(0, "sync", "--agent", "gemini");
  show(0, "sync", "--agent", "gemini", "--write");
  show(0, "sync", "--agent", "gemini", "--check");
  console.log("\nLook up a renamed Make target without running make\n");
  project.put("Makefile", "test:\n\t@echo example\n");
  project.put("api/AGENTS.md", "Run `make test-old`.\n");
  show(1, "--strict");
  console.log(
    "\nTrace a handbook, validate a Cargo package and preview a guide\n",
  );
  project.put(
    "api/AGENTS.md",
    "Read `handbook.md`. Run `cargo test -p shop`.\n",
  );
  project.put("api/handbook.md", "Development notes for the demo.");
  project.put("api/Cargo.toml", '[package]\nname = "shop"');
  show(0, "inspect", "--target", "api", "--deep");
  show(0, "generate");
  show(0, "workspace", ".", "--deep", "--html", "report.html");
  console.log("\nExplain a rule and generate a health score badge\n");
  show(0, "explain", "missing-script");
  show(0, "badge", ".", "--format", "markdown");
  show(0, "badge", ".", "--output", "badge.svg");
} finally {
  project.cleanup();
}
