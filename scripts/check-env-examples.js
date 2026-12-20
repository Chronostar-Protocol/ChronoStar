#!/usr/bin/env node
// CI script: validate .env.example files against config readers (#622)
import { readFileSync } from "fs";
import { execSync } from "child_process";

// Keys intentionally in .env.example but not read by config (documented extras,
// comments-only lines, or keys used only in tests).
const ALLOWLIST = new Set([
  "TRUST_PROXY",           // parsed inline, not in the main config object shape
  "PUBLIC_BASE_URL",       // optional; config reads it but grep may not catch the pattern
  "MAINTENANCE_WINDOW_UTC",// optional keeper key — present in example for documentation
  "NODE_ENV",              // set by runtime, in example as a reminder
]);

// Keys read by config but intentionally absent from .env.example
// (secrets that must never have placeholder values in source).
const SKIP_MISSING_FROM_EXAMPLE = new Set([]);

let exitCode = 0;
function fail(msg) { console.error(`FAIL: ${msg}`); exitCode = 1; }
function ok(msg) { console.log(`OK:   ${msg}`); }

function parseExample(path) {
  try {
    return new Set(
      readFileSync(path, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"))
        .map((l) => l.split("=")[0].trim())
    );
  } catch {
    fail(`Cannot read ${path}`);
    return new Set();
  }
}

function extractConfigKeys(path) {
  try {
    const src = readFileSync(path, "utf8");
    // Match process.env.KEY or process.env['KEY'] or process.env["KEY"]
    const re = /process\.env(?:\.([A-Z_][A-Z0-9_]+)|\[['"]([A-Z_][A-Z0-9_]+)['"]\])/g;
    const keys = new Set();
    for (const m of src.matchAll(re)) {
      keys.add(m[1] ?? m[2]);
    }
    return keys;
  } catch {
    fail(`Cannot read ${path}`);
    return new Set();
  }
}

function extractTsConfigKeys(path) {
  try {
    const src = readFileSync(path, "utf8");
    // Also match process.env?.KEY (optional chaining)
    const re = /process\.env\??(?:\.([A-Z_][A-Z0-9_]+)|\[['"]([A-Z_][A-Z0-9_]+)['"]\])/g;
    const keys = new Set();
    for (const m of src.matchAll(re)) {
      keys.add(m[1] ?? m[2]);
    }
    return keys;
  } catch {
    fail(`Cannot read ${path}`);
    return new Set();
  }
}

function checkWorkspace(label, examplePath, configPath, extractFn) {
  console.log(`\n── ${label} ──`);
  const exampleKeys = parseExample(examplePath);
  const configKeys = extractFn(configPath);

  for (const key of exampleKeys) {
    if (ALLOWLIST.has(key)) { ok(`${key} (allowlisted)`); continue; }
    if (!configKeys.has(key)) {
      fail(`${key} is in ${examplePath} but not read by ${configPath}`);
    } else {
      ok(key);
    }
  }

  for (const key of configKeys) {
    if (SKIP_MISSING_FROM_EXAMPLE.has(key)) continue;
    if (!exampleKeys.has(key) && !ALLOWLIST.has(key)) {
      fail(`${key} is read by ${configPath} but missing from ${examplePath}`);
    }
  }
}

checkWorkspace("backend", "backend/.env.example", "backend/src/config.js", extractConfigKeys);
checkWorkspace("keeper",  "keeper/.env.example",  "keeper/src/config.js",  extractConfigKeys);
checkWorkspace("frontend","frontend/.env.example","frontend/src/lib/config.ts", extractTsConfigKeys);

process.exit(exitCode);
