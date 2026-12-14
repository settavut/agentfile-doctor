import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isObject, localPath, type Add, type Finding } from "./project.js";
import { ruleMap } from "./rules.js";

export type RuleSeverity = "error" | "warning" | "off";

export type DoctorConfig = {
  file?: string;
  ignore: string[];
  respectGitignore: boolean;
  maxTokens?: number;
  rules: Record<string, RuleSeverity>;
};

export const CONFIG_FILE = ".agentdoctor.json";
const allowedKeys = new Set([
  "$schema",
  "ignore",
  "respectGitignore",
  "maxTokens",
  "rules",
]);

export function defaultConfig(): DoctorConfig {
  return { ignore: [], respectGitignore: true, rules: {} };
}

export function loadConfig(root: string, add: Add): DoctorConfig {
  const config = defaultConfig();
  const abs = join(root, CONFIG_FILE);
  const status = localPath(root, abs);
  if (status === "missing") return config;

  const fail = (message: string) =>
    add({
      file: CONFIG_FILE,
      line: 1,
      severity: "error",
      rule: "invalid-config",
      message,
    });

  if (status !== "ok") {
    fail("Skipped symbolic link or external .agentdoctor.json.");
    return config;
  }

  const stat = statSync(abs);
  if (!stat.isFile() || stat.size > 1024 * 1024) {
    fail("Expected a regular .agentdoctor.json file of at most 1 MiB.");
    return config;
  }

  let data: unknown;
  try {
    data = JSON.parse(readFileSync(abs, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    fail("Could not parse .agentdoctor.json as JSON.");
    return config;
  }

  if (!isObject(data)) {
    fail("Expected a JSON object in .agentdoctor.json.");
    return config;
  }

  config.file = CONFIG_FILE;

  for (const key of Object.keys(data)) {
    if (!allowedKeys.has(key)) {
      fail(`Unknown configuration key ${JSON.stringify(key)}.`);
    }
  }

  if (data.ignore !== undefined) {
    if (
      !Array.isArray(data.ignore) ||
      data.ignore.some(
        (item) => typeof item !== "string" || !item.trim() || item.length > 512,
      )
    ) {
      fail('Expected "ignore" to be an array of non-empty pattern strings.');
    } else {
      config.ignore = data.ignore as string[];
    }
  }

  if (data.respectGitignore !== undefined) {
    if (typeof data.respectGitignore !== "boolean") {
      fail('Expected "respectGitignore" to be a boolean.');
    } else {
      config.respectGitignore = data.respectGitignore;
    }
  }

  if (data.maxTokens !== undefined) {
    if (
      typeof data.maxTokens !== "number" ||
      !Number.isSafeInteger(data.maxTokens) ||
      data.maxTokens < 1
    ) {
      fail('Expected "maxTokens" to be a positive integer.');
    } else {
      config.maxTokens = data.maxTokens;
    }
  }

  if (data.rules !== undefined) {
    if (!isObject(data.rules)) {
      fail('Expected "rules" to map rule IDs to "error", "warning", or "off".');
    } else {
      for (const [ruleId, severity] of Object.entries(data.rules)) {
        if (!ruleMap.has(ruleId)) {
          fail(`Unknown rule ${JSON.stringify(ruleId)} in "rules".`);
          continue;
        }
        if (
          severity !== "error" &&
          severity !== "warning" &&
          severity !== "off"
        ) {
          fail(
            `Invalid severity for rule ${JSON.stringify(ruleId)}. Use "error", "warning", or "off".`,
          );
          continue;
        }
        if (ruleId === "invalid-config" && severity === "off") {
          fail('Rule "invalid-config" cannot be disabled.');
          continue;
        }
        config.rules[ruleId] = severity;
      }
    }
  }

  return config;
}

export function applyRules(
  findings: Finding[],
  rules: Record<string, RuleSeverity>,
): Finding[] {
  const result: Finding[] = [];
  for (const finding of findings) {
    if (finding.rule === "invalid-config") {
      result.push(finding);
      continue;
    }
    const override = rules[finding.rule];
    if (override === "off") continue;
    if (override === "error" || override === "warning") {
      result.push({ ...finding, severity: override });
    } else {
      result.push(finding);
    }
  }
  return result;
}
