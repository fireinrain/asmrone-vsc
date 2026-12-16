#!/usr/bin/env node
// Reports Chinese UI strings that have no entry in shared/locales/en.ts.
// Usage: node scripts/check-i18n.mjs [--strict]
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const strict = process.argv.includes("--strict");
const CJK = /[\u4e00-\u9fff]/;
const STRING = /["'`]([^"'`\n]*[\u4e00-\u9fff][^"'`\n]*)["'`]/g;

function normalize(value) {
  return value
    .replace(/\\n/g, " ")
    .replace(/\\"/g, '"')
    .replace(/\d+/g, "{n}")
    .replace(/\s+/g, " ")
    .trim();
}

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, files);
    else if (/\.(ts|tsx)$/.test(name)) files.push(full);
  }
  return files;
}

const dictionary = readFileSync(path.join(root, "shared/locales/en.ts"), "utf8");
const keys = new Set(
  [...dictionary.matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)].map((match) => normalize(match[1])),
);

const missing = new Map();
for (const file of [...walk(path.join(root, "src")), ...walk(path.join(root, "webview/src"))]) {
  const relative = path.relative(root, file);
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    for (const match of line.matchAll(STRING)) {
      const value = normalize(match[1]);
      if (!value || keys.has(value) || missing.has(value)) continue;
      missing.set(value, `${relative}:${index + 1}`);
    }
  });
}

if (!missing.size) {
  console.log("i18n: all extracted strings have dictionary entries.");
  process.exit(0);
}

console.warn(`i18n: ${missing.size} string(s) without an en dictionary entry:`);
for (const [value, where] of [...missing].sort((a, b) => a[1].localeCompare(b[1]))) {
  console.warn(`  ${where}  ${value}`);
}
process.exit(strict ? 1 : 0);
