import { lstatSync, writeFileSync } from "node:fs";
import { sep } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { audit, type Report } from "./audit.js";

export type BadgeFormat = "svg" | "json" | "markdown";
export type BadgeStyle = "flat" | "flat-square";

const formats: readonly BadgeFormat[] = ["svg", "json", "markdown"];
const styles: readonly BadgeStyle[] = ["flat", "flat-square"];

export function badgeData(report: Report, label = "Agent Doctor") {
  if (report.score === null)
    return {
      schemaVersion: 1,
      label,
      message: "unscored",
      color: "lightgrey",
      hex: "#64748b",
    };
  const message = `${report.score}/100`;
  if (report.score >= 90 && report.errors === 0)
    return {
      schemaVersion: 1,
      label,
      message,
      color: "brightgreen",
      hex: "#22c55e",
    };
  if (report.score >= 70 && report.errors === 0)
    return {
      schemaVersion: 1,
      label,
      message,
      color: "yellow",
      hex: "#d97706",
    };
  return {
    schemaVersion: 1,
    label,
    message,
    color: "red",
    hex: "#ef4444",
  };
}

// Verdana 11px advance widths, grouped by characters that share a width.
const widths: readonly (readonly [string, number])[] = [
  ["'ijl|", 2.97],
  [",.:;[]IJft", 3.87],
  [" ", 4.06],
  ["!r", 4.36],
  ["(){}`", 4.74],
  ["-/\\", 5.08],
  ['"*sz', 5.17],
  ["EFLckvy", 5.78],
  ["?PTYZ_", 6.4],
  ["Sabdeghnopqu", 6.7],
  ["#+0123456789<=>^ABCHKNRUX~", 7.48],
  ["DGOQ", 8.33],
  ["&", 8.79],
  ["w", 8.95],
  ["M", 9.45],
  ["m", 10.34],
  ["W", 10.67],
  ["@", 11.82],
  ["%", 12.1],
];

function measure(text: string) {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    const group = widths.find(([chars]) => chars.includes(ch));
    width += code >= 0x2e80 ? 11 : (group?.[1] ?? 7.5);
  }
  return width;
}

// Pick the text colour with the higher WCAG contrast against the background.
function ink(hex: string) {
  const channel = (at: number) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.2 ? "#101d2d" : "#ffffff";
}

function escapeXml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function badgeSvg(
  report: Report,
  options?: { label?: string; style?: BadgeStyle },
): string {
  const data = badgeData(report, options?.label);
  const style = options?.style ?? "flat";
  const left = Math.ceil(measure(data.label) + 10);
  const right = Math.ceil(measure(data.message) + 10);
  const width = left + right;
  const radius = style === "flat" ? 3 : 0;
  const description = `${data.label}: ${data.message}`;
  // Identical badges share an id; different badges inlined on one page do not.
  const clip =
    "b" +
    [...(description + style)]
      .reduce((h, ch) => (h * 31 + ch.codePointAt(0)!) >>> 0, 7)
      .toString(36);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${escapeXml(description)}">
<title>${escapeXml(description)}</title>
<defs><clipPath id="${clip}"><rect width="${width}" height="20" rx="${radius}"/></clipPath></defs>
<g clip-path="url(#${clip})"><rect width="${left}" height="20" fill="#101d2d"/><rect x="${left}" width="${right}" height="20" fill="${data.hex}"/></g>
<g fill="${ink(data.hex)}" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" text-rendering="geometricPrecision">
<text x="${left / 2}" y="14" fill="#ffffff">${escapeXml(data.label)}</text>
<text x="${left + right / 2}" y="14" font-weight="bold">${escapeXml(data.message)}</text>
</g>
</svg>`;
}

export function badgeMarkdown(
  report: Report,
  options?: { label?: string; style?: BadgeStyle; output?: string },
): string {
  const { label, message, color } = badgeData(report, options?.label);
  if (options?.output !== undefined)
    return `![${label}](${options.output.split(sep).join("/")})`;
  const encode = (text: string) =>
    encodeURIComponent(
      text.replaceAll("-", "--").replaceAll("_", "__").replaceAll(" ", "_"),
    );
  const style = options?.style === "flat-square" ? "&style=flat-square" : "";
  return `![${label}](https://img.shields.io/badge/${encode(label)}-${encode(message)}-${color}?labelColor=101d2d${style})`;
}

export function badge(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      format: { type: "string", default: "svg" },
      style: { type: "string", default: "flat" },
      label: { type: "string", default: "Agent Doctor" },
      output: { type: "string" },
      force: { type: "boolean" },
      deep: { type: "boolean" },
      "max-tokens": { type: "string" },
    },
  });
  if (positionals.length > 1) throw new Error("Pass one project directory.");
  const format = formats.find((f) => f === values.format);
  if (!format) throw new Error("Choose --format svg, json or markdown.");
  const style = styles.find((s) => s === values.style);
  if (!style) throw new Error("Choose --style flat or flat-square.");
  const label = stripVTControlCharacters(values.label)
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
  if (!label) throw new Error("Choose a non-empty --label.");
  if (label.length > 64)
    throw new Error("Keep --label to 64 characters or fewer.");
  const output = values.output;
  if (output !== undefined && format === "markdown")
    throw new Error("Use --output with --format svg or json.");
  let maxTokens: number | undefined;
  if (values["max-tokens"] !== undefined) {
    maxTokens = Number(values["max-tokens"]);
    if (!Number.isSafeInteger(maxTokens) || maxTokens < 1)
      throw new Error("Pass a positive integer for --max-tokens.");
  }
  const report = audit(positionals[0] ?? ".", { deep: values.deep, maxTokens });
  const content =
    format === "svg"
      ? badgeSvg(report, { label, style })
      : format === "json"
        ? JSON.stringify(badgeData(report, label), null, 2)
        : badgeMarkdown(report, { label, style });
  if (output !== undefined) {
    if (values.force) {
      if (lstatSync(output, { throwIfNoEntry: false })?.isSymbolicLink())
        throw new Error(
          "--output points to a symbolic link. Choose a regular file.",
        );
      writeFileSync(output, content + "\n");
    } else writeFileSync(output, content + "\n", { flag: "wx" });
    console.log(`Saved badge to ${output}`);
    return;
  }
  console.log(content);
}
