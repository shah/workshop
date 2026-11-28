#!/usr/bin/env -S bun --no-env-file
/**
 * The gate before every commit and in CI: `bun run check`.
 *
 *  1. strict `tsc` over src/, model/ and tools/ (the program is one program)
 *  2. the typing rules (no any, no casts in model/ and tools/, a ratchet in src/)
 *  3. every generated file is current
 *  4. the ontology has no dangling reference
 *  5. every shipped profile is modeled, has a guide, and uses no private-only selector
 *  6. both bootstraps pin the same Bun with the same checksums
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
import { bunPin } from "../src/workshop.ts";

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

// 6. The bootstraps pin the same Bun.
const sh = readFileSync(join(root, "install", "bootstrap.sh"), "utf8");
const ps1 = readFileSync(join(root, "install", "bootstrap.ps1"), "utf8");
const shVersion = /^BUN_VERSION=(\S+)$/m.exec(sh)?.[1];
const psVersion = /\$BunVersion = '([^']+)'/.exec(ps1)?.[1];
if (shVersion === undefined || shVersion !== psVersion) {
  const message = `bootstraps pin different Bun versions (${shVersion} vs ${psVersion})`;
  problems.push(message);
  console.error(`FAIL ${message}`);
}
if (shVersion !== undefined && shVersion !== bunPin.version) {
  const message = `bunPin (${bunPin.version}) differs from the bootstraps (${shVersion})`;
  problems.push(message);
  console.error(`FAIL ${message}`);
}
const shSums = new Map(
  [...sh.matchAll(/^\s+([a-z0-9-]+)\) echo ([0-9a-f]{64}) ;;$/gm)].flatMap(
    (m) =>
      m[1] !== undefined && m[2] !== undefined ? [[m[1], m[2]] as const] : [],
  ),
);
const psSums = new Map(
  [...ps1.matchAll(/^\s+'([a-z0-9-]+)'\s+= '([0-9a-f]{64})'$/gm)].flatMap(
    (m) =>
      m[1] !== undefined && m[2] !== undefined ? [[m[1], m[2]] as const] : [],
  ),
);
if (shSums.size < 6 || psSums.size < 3) {
  problems.push("could not read the pinned Bun checksums from the bootstraps");
  console.error(
    "FAIL could not read the pinned Bun checksums from the bootstraps",
  );
}
for (const [target, sum] of psSums)
  if (shSums.has(target) && shSums.get(target) !== sum) {
    problems.push(`Bun checksum for ${target} differs between bootstraps`);
    console.error(`FAIL Bun checksum for ${target} differs between bootstraps`);
  }
console.log(
  `ok   bootstraps pin Bun ${shVersion ?? "?"} with ${shSums.size + psSums.size} checksums`,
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
