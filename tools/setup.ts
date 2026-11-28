#!/usr/bin/env -S bun --no-env-file
/**
 * `bun run setup`: installs a git pre-commit hook that regenerates the
 * documents and the ontology, and stages them, so a commit never carries a
 * stale generated file. Safe to re-run; it only writes `.git/hooks/pre-commit`
 * when that file is absent or is the one this script wrote.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const marker = "# managed by tools/setup.ts";
const hook = `#!/bin/sh
${marker}
set -e
bun --no-env-file tools/gen.ts
git add README.md AGENTS.md specs docs ontology
`;
const dir = join(root, ".git", "hooks");
const file = join(dir, "pre-commit");
if (!existsSync(join(root, ".git"))) {
  console.error("Not a git checkout; nothing to install.");
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
if (existsSync(file) && !readFileSync(file, "utf8").includes(marker)) {
  console.error(`${file} exists and is not ours; leaving it alone.`);
  process.exit(1);
}
if (existsSync(file) && readFileSync(file, "utf8") === hook)
  console.log("Hook already installed.");
else {
  writeFileSync(file, hook);
  chmodSync(file, 0o755);
  console.log(
    "Installed .git/hooks/pre-commit: it regenerates the documents on commit.",
  );
}
