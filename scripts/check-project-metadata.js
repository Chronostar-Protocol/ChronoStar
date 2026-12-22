import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function checkProjectMetadata(root = process.cwd()) {
  const read = (file) => readFileSync(resolve(root, file), "utf8");
  function json(file) {
    try {
      return JSON.parse(read(file));
    } catch (error) {
      throw new Error(`${file}: ${error.message}`);
    }
  }

  const project = json("package.json");
  const workspaces = Array.isArray(project.workspaces)
    ? project.workspaces
    : project.workspaces?.packages;
  if (!Array.isArray(workspaces) || !workspaces.every((value) => typeof value === "string")) {
    throw new Error("Missing workspace directory list in package.json");
  }
  for (const workspace of workspaces) {
    // ChronoStar lists explicit workspace directories, not globs.
    json(`${workspace}/package.json`);
  }

  const hasMitLicense = /^MIT License\s*$/m.test(read("LICENSE"));
  const readmeHasMit = /^MIT\s+[—–-]\s+see \[LICENSE\]\(\.\/LICENSE\)/m.test(read("README.md"));
  const rootLockLicense = json("package-lock.json").packages?.[""]?.license;
  if (!hasMitLicense || !readmeHasMit || project.license !== "MIT" || rootLockLicense !== project.license) {
    throw new Error("Repository LICENSE, README, root package.json and root lockfile must agree on MIT");
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    checkProjectMetadata();
    console.log("Workspace manifests parse and project license metadata agrees.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
