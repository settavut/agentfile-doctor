import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

export function fixture(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "agentfile-doctor-"));
  function put(name, value) {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      typeof value === "string" ? value : JSON.stringify(value),
    );
  }
  for (const [name, value] of Object.entries(files)) put(name, value);
  return {
    root,
    put,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
