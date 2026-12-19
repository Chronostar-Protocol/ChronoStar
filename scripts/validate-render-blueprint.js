#!/usr/bin/env node
// CI script: validate render.yaml structure (#621)
// Uses only Node built-ins — no extra dependencies.
import { readFileSync } from "fs";

const REQUIRED_SERVICE_NAMES = ["chronostar-backend", "chronostar-keeper"];
const DEPRECATED_KEYS = ["autoDeploy", "pullRequestPreviewsEnabled", "staticPublishPath"];
const REQUIRED_ENV_KEYS = {
  "chronostar-backend": [
    "VAULT_CONTRACT_ID",
    "STREAM_CONTRACT_ID",
    "DCA_CONTRACT_ID",
    "STELLAR_RPC_URL",
    "STELLAR_NETWORK_PASSPHRASE",
    "PORT",
  ],
  "chronostar-keeper": [
    "KEEPER_SECRET",
    "VAULT_CONTRACT_ID",
    "STREAM_CONTRACT_ID",
    "DCA_CONTRACT_ID",
    "STELLAR_RPC_URL",
    "STELLAR_NETWORK_PASSPHRASE",
    "PORT",
  ],
};

let exitCode = 0;
function fail(msg) {
  console.error(`FAIL: ${msg}`);
  exitCode = 1;
}
function ok(msg) {
  console.log(`OK:   ${msg}`);
}

// Minimal YAML parser for the render.yaml subset we need:
// handles top-level 'services:' list with scalar and envVars fields.
function parseRenderYaml(text) {
  const lines = text.split("\n");
  const services = [];
  let cur = null;
  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, ""); // strip comments
    if (/^services:/.test(line)) continue;
    // new service entry
    if (/^  - /.test(line)) {
      cur = { envVars: [] };
      services.push(cur);
      const kv = line.replace(/^  - /, "").trim();
      const m = kv.match(/^(\w+):\s*(.*)$/);
      if (m && cur) cur[m[1]] = m[2];
      continue;
    }
    if (!cur) continue;
    // top-level service key
    const topKv = line.match(/^    (\w+):\s*(.+)$/);
    if (topKv) {
      cur[topKv[1]] = topKv[2];
      continue;
    }
    // envVar entry
    const envKey = line.match(/^      - key:\s*(.+)$/);
    if (envKey) {
      cur.envVars.push({ key: envKey[1].trim() });
    }
  }
  return { services };
}

let raw;
try {
  raw = readFileSync("render.yaml", "utf8");
} catch {
  fail("render.yaml not found");
  process.exit(1);
}
ok("render.yaml is readable");

let blueprint;
try {
  blueprint = parseRenderYaml(raw);
} catch (e) {
  fail(`render.yaml could not be parsed: ${e.message}`);
  process.exit(1);
}
ok("render.yaml structure is parseable");

const services = blueprint.services ?? [];

for (const name of REQUIRED_SERVICE_NAMES) {
  if (services.some((s) => s.name === name)) {
    ok(`Required service "${name}" present`);
  } else {
    fail(`Required service "${name}" missing`);
  }
}

for (const svc of services) {
  const deprecated = DEPRECATED_KEYS.filter((k) => k in svc);
  if (deprecated.length > 0) {
    fail(`Service "${svc.name}" uses deprecated keys: ${deprecated.join(", ")}`);
  } else {
    ok(`Service "${svc.name}": no deprecated keys`);
  }

  const required = REQUIRED_ENV_KEYS[svc.name];
  if (!required) continue;
  const declared = (svc.envVars ?? []).map((e) => e.key);
  for (const key of required) {
    if (declared.includes(key)) {
      ok(`  ${svc.name}: env key ${key} present`);
    } else {
      fail(`  ${svc.name}: required env key ${key} missing`);
    }
  }
}

process.exit(exitCode);
