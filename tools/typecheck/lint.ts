#!/usr/bin/env -S bun --no-env-file
/**
 * The typing rules, enforced on the syntax tree (not with regular expressions):
 *
 * - `model/` and `tools/` contain no `any`, no `as` casts, no `<T>x`
 *   assertions and no non-null `!`. Their data is closed tagged unions and
 *   literal-union identifiers, and external data goes through typed decoders.
 * - `src/` must not get worse: the counts in `tools/typecheck/baseline.json`
 *   are a ratchet. A count above the baseline fails; a count below it fails
 *   too, so the baseline is lowered in the same commit and never creeps back.
 *
 * `as const` and `satisfies` are fine: they check, they don't override.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "@typescript/typescript6";

const root = resolve(import.meta.dir, "..", "..");

interface Counts {
  any: number;
  as: number;
  assertion: number;
  nonNull: number;
}
const keys = ["any", "as", "assertion", "nonNull"] as const;
const zero = (): Counts => ({ any: 0, as: 0, assertion: 0, nonNull: 0 });
const baselineFile = join(import.meta.dir, "baseline.json");

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (name === "node_modules") continue;
    if (statSync(full).isDirectory()) out.push(...files(full));
    else if (name.endsWith(".ts") && !name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

function count(file: string): Counts {
  const counts = zero();
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.ESNext,
    true,
  );
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) counts.any++;
    else if (ts.isAsExpression(node) && !ts.isConstTypeReference(node.type))
      counts.as++;
    else if (ts.isTypeAssertionExpression(node)) counts.assertion++;
    else if (ts.isNonNullExpression(node)) counts.nonNull++;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return counts;
}

function total(paths: string[]): Counts {
  const sum = zero();
  for (const path of paths) {
    const c = count(path);
    sum.any += c.any;
    sum.as += c.as;
    sum.assertion += c.assertion;
    sum.nonNull += c.nonNull;
  }
  return sum;
}

const problems: string[] = [];

for (const dir of ["model", "tools", "packages", "bin"]) {
  for (const path of files(join(root, dir))) {
    const c = count(path);
    const found = Object.entries(c).filter(([, n]) => n > 0);
    if (found.length)
      problems.push(
        `${relative(root, path)}: ${found.map(([k, n]) => `${n} ${k}`).join(", ")} (model and tools allow none)`,
      );
  }
}

const now = total(files(join(root, "src")));
const update = process.argv.includes("--update");
if (update) {
  writeFileSync(baselineFile, `${JSON.stringify(now, null, 2)}\n`);
  console.log(`baseline: ${JSON.stringify(now)}`);
} else {
  const raw: unknown = JSON.parse(readFileSync(baselineFile, "utf8"));
  const base = zero();
  if (typeof raw === "object" && raw !== null)
    for (const key of keys) {
      const value = Object.entries(raw).find(([k]) => k === key)?.[1];
      if (typeof value === "number") base[key] = value;
    }
  for (const key of keys) {
    if (now[key] > base[key])
      problems.push(
        `src/: ${now[key]} ${key} is more than the baseline ${base[key]}`,
      );
    if (now[key] < base[key])
      problems.push(
        `src/: ${now[key]} ${key} is below the baseline ${base[key]}; run \`bun tools/typecheck/lint.ts --update\` and commit it`,
      );
  }
}

if (problems.length) {
  for (const problem of problems) console.error(`FAIL ${problem}`);
  process.exit(1);
}
console.log(
  `Typing rules hold. src/ has ${now.as} casts, ${now.nonNull} non-null assertions, ${now.assertion} angle-bracket assertions and ${now.any} any (ratchet).`,
);
