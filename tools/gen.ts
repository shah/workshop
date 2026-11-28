#!/usr/bin/env -S bun --no-env-file
/**
 * Generates every document and the ontology from the model.
 *
 *   bun tools/gen.ts           write what changed
 *   bun tools/gen.ts --check   write nothing; exit 1 when a generated file is stale
 *
 * Generated: README.md, AGENTS.md, specs/001-workshop/spec.md,
 * docs/profiles/<id>.md and ontology/workshop.ttl. The engine is
 * packages/docgen; this file says what the Workshop generates.
 */
import { resolve } from "node:path";
import { guideDoc } from "../model/guide.ts";
import { guides } from "../model/guides/index.ts";
import { pages } from "../model/docs/index.ts";
import { render, type Generator } from "../packages/docgen/doc.ts";
import { sync } from "../packages/docgen/sync.ts";
import { buildOntology, toTurtle } from "./ontology.ts";

export const root = resolve(import.meta.dir, "..");

const generator: Generator = { tool: "tools/gen.ts", command: "bun run gen" };

/** Every generated file: repository-relative path to its exact content. */
export async function outputs(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const page of pages)
    files.set(page.path, render(page.doc, page.source, generator));
  for (const guide of Object.values(guides))
    files.set(
      `docs/profiles/${guide.id}.md`,
      render(guideDoc(guide), `model/guides/${guide.id}.ts`, generator),
    );
  files.set("ontology/workshop.ttl", toTurtle(await buildOntology(root)));
  return files;
}

if (import.meta.main) {
  const checkOnly = process.argv.includes("--check");
  const files = await outputs();
  const report = sync(root, files, {
    check: checkOnly,
    owned: ["docs/profiles"],
  });
  for (const path of report.wrote) console.log(`wrote ${path}`);
  for (const path of report.removed) console.log(`removed ${path}`);
  if (report.problems.length) {
    for (const problem of report.problems) console.error(`FAIL ${problem}`);
    console.error("Run `bun run gen` and commit the result.");
    process.exit(1);
  }
  if (checkOnly) console.log(`Generated files are current (${files.size}).`);
}
