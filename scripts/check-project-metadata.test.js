import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkProjectMetadata } from "./check-project-metadata.js";

test("actual manifests, README, and LICENSE agree", () => {
  assert.doesNotThrow(() => checkProjectMetadata());
});

test("fails for malformed workspace metadata and for license drift", (t) => {
  const root = mkdtempSync(join(tmpdir(), "chronostar-metadata-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, body) => writeFileSync(join(root, file), body);
  mkdirSync(join(root, "backend"));
  write("LICENSE", "MIT License\n");
  write("README.md", "MIT — see [LICENSE](./LICENSE)\n");
  write("package.json", '{"workspaces":["backend"],"license":"MIT"}');
  write("package-lock.json", '{"packages":{"":{"license":"MIT"}}}');
  write("backend/package.json", '{"name":"backend" "private":true}');
  assert.throws(() => checkProjectMetadata(root), /backend\/package\.json/);
  write("backend/package.json", '{"name":"backend","private":true}');
  assert.doesNotThrow(() => checkProjectMetadata(root));
  write("package.json", '{"workspaces":["backend"],"license":"Apache-2.0"}');
  assert.throws(() => checkProjectMetadata(root), /must agree on MIT/);
});
