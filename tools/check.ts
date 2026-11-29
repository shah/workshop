#!/usr/bin/env -S bun --no-env-file
/**
 * The gate before every commit and in CI: `bun run check`.
 *
 *  1. strict `tsc` over src/, model/ and tools/ (the program is one program)
 *  2. the typing rules (no any, no casts in model/ and tools/, a ratchet in src/)
 *  3. every generated file is current
 *  4. the ontology has no dangling reference
 *  5. every shipped profile is modeled, has a guide, and uses no private-only selector
 *  6. both bootstraps pin the same mise (with checksums) and Bun
 *  7. requirement ids are unique
 *
 * The self-test (`bun run test`) is separate because it takes longer.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { privateOnlySelectors } from "../model/ontology-text.ts";
import { pages } from "../model/docs/index.ts";
import { guides } from "../model/guides/index.ts";
import { shippedProfiles } from "../model/guide.ts";
import { buildOntology, dangling, shippedProfileFiles } from "./ontology.ts";
import { miseRelease } from "../src/workshop.ts";

const root = resolve(import.meta.dir, "..");
const problems: string[] = [];

function run(label: string, command: string[], cwd = root): void {
  const result = Bun.spawnSync(command, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const output =
    `${result.stdout.toString()}${result.stderr.toString()}`.trim();
  if (result.exitCode === 0) {
    console.log(`ok   ${label}`);
    return;
  }
  problems.push(label);
  console.error(`FAIL ${label}\n${output}`);
}

// 1. Type check (installs the pinned compiler beside the config the first time).
const typecheck = join(root, "tools", "typecheck");
if (!existsSync(join(typecheck, "node_modules", "typescript")))
  run(
    "install the type checker",
    ["bun", "install", "--frozen-lockfile"],
    typecheck,
  );
// The documentation site has its own pinned packages (Shiki, marked, Mermaid).
const siteDir = join(root, "tools", "site");
if (!existsSync(join(siteDir, "node_modules", "shiki")))
  run(
    "install the site packages",
    ["bun", "install", "--frozen-lockfile"],
    siteDir,
  );
run("strict type check", [
  join(typecheck, "node_modules", ".bin", "tsc"),
  "-p",
  typecheck,
]);

// 2. Typing rules.
run("typing rules", [
  process.execPath,
  "--no-env-file",
  join(typecheck, "lint.ts"),
]);

// 3. Generated files are current.
run("generated files are current", [
  process.execPath,
  "--no-env-file",
  join(root, "tools", "gen.ts"),
  "--check",
]);

// The documentation site builds and every internal link resolves.
run("documentation site builds, links resolve", [
  process.execPath,
  "--no-env-file",
  join(siteDir, "build.ts"),
  "--check",
]);

// 4 and 5. The ontology and the profiles.
const entities = await buildOntology(root);
for (const problem of dangling(entities)) {
  problems.push(problem);
  console.error(`FAIL ${problem}`);
}
const onDisk = shippedProfileFiles(root);
const modeled = [...shippedProfiles].sort();
if (JSON.stringify(onDisk) !== JSON.stringify(modeled)) {
  const message = `profiles on disk [${onDisk.join(", ")}] differ from the model [${modeled.join(", ")}]`;
  problems.push(message);
  console.error(`FAIL ${message}`);
}
for (const [id, guide] of Object.entries(guides))
  if (guide.id !== id) {
    problems.push(`guide ${id} says it is ${guide.id}`);
    console.error(`FAIL guide ${id} says it is ${guide.id}`);
  }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
function selectorKinds(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(selectorKinds);
  if (!isRecord(value)) return [];
  const own = typeof value["kind"] === "string" ? [value["kind"]] : [];
  return [...own, ...Object.values(value).flatMap(selectorKinds)];
}
for (const id of onDisk) {
  const mod: unknown = await import(join(root, "src", "profile.d", `${id}.ts`));
  const selector = isRecord(mod) ? mod["selector"] : undefined;
  for (const kind of selectorKinds(selector))
    if (privateOnlySelectors.some((name) => name === kind)) {
      const message = `profile ${id}: ${kind} selectors belong only in a private profile.d`;
      problems.push(message);
      console.error(`FAIL ${message}`);
    }
}
console.log(
  `ok   ${entities.length} ontology entities, ${onDisk.length} profiles, ${Object.keys(guides).length} guides`,
);

// 6. The bootstraps pin the same mise, and match the constants.
const sh = readFileSync(join(root, "install", "bootstrap.sh"), "utf8");
const ps1 = readFileSync(join(root, "install", "bootstrap.ps1"), "utf8");
const pinChecks: Array<
  [string, string | undefined, string | undefined, string]
> = [
  [
    "mise",
    /^MISE_VERSION=(\S+)$/m.exec(sh)?.[1],
    /\$MiseVersion = '([^']+)'/.exec(ps1)?.[1],
    miseRelease.version,
  ],
];
for (const [name, inSh, inPs, constant] of pinChecks) {
  if (inSh === undefined || inSh !== inPs || inSh !== constant) {
    const message = `${name} pins differ: bootstrap.sh ${inSh}, bootstrap.ps1 ${inPs}, src/workshop.ts ${constant}`;
    problems.push(message);
    console.error(`FAIL ${message}`);
  }
}
const sums = [
  ...sh.matchAll(/^\s+[a-z0-9-]+\) echo ([0-9a-f]{64}) ;;$/gm),
  ...ps1.matchAll(/^\s+'[a-z0-9-]+'\s+= '([0-9a-f]{64})'$/gm),
];
if (sums.length !== 8) {
  const message = `expected 8 pinned mise checksums in the bootstraps, found ${sums.length}`;
  problems.push(message);
  console.error(`FAIL ${message}`);
}
console.log(
  `ok   bootstraps pin mise ${miseRelease.version} (${sums.length} checksums) (Bun and Oh My Posh follow latest)`,
);

// 7. Requirement ids are unique.
const seen = new Set<string>();
for (const page of pages)
  for (const block of page.doc)
    if (block.kind === "requirement") {
      if (seen.has(block.id)) {
        problems.push(`${block.id} appears twice`);
        console.error(`FAIL ${block.id} appears twice`);
      }
      seen.add(block.id);
    }
console.log(`ok   ${seen.size} requirements, none repeated`);

if (problems.length) {
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log("\nAll checks passed.");
