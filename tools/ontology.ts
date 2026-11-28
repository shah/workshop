/**
 * The ontology of the Workshop, built from the code. Nothing here is typed in
 * by hand twice: every list of controlled values (commands, platforms, steps,
 * selectors, ...) is read from `src/workshop.ts`, the words that describe them
 * come from `model/ontology-text.ts` (whose keys are those same unions), and
 * each profile is loaded and described by its own `about`, `selector` and
 * `commands` exports. `toTurtle` prints the result as `ontology/workshop.ttl`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as ws from "../src/workshop.ts";
import {
  binaryText,
  commandText,
  hookKindText,
  packageManagerText,
  pathText,
  platformText,
  privateOnlySelectors,
  secretScopeText,
  selectorKindText,
  shellText,
  stepKindText,
} from "../model/ontology-text.ts";
import { shippedProfiles } from "../model/guide.ts";

export const namespace = "https://github.com/shah/workshop/ontology#";

/** The classes of the vocabulary. A triple can only use a class listed here. */
export const classes = [
  "Toolkit",
  "Runtime",
  "BootstrapScript",
  "Theme",
  "Command",
  "Platform",
  "ShellTarget",
  "SecretScope",
  "StepKind",
  "SelectorKind",
  "HookKind",
  "Profile",
  "PinnedBinary",
  "PackageManager",
  "Dependency",
  "XdgPath",
] as const;
export type ClassName = (typeof classes)[number];

/** The properties of the vocabulary. A triple can only use a property listed here. */
export const properties = [
  "name",
  "path",
  "docPath",
  "version",
  "idempotent",
  "runtime",
  "upstream",
  "workspacesVariable",
  "workspacesDefault",
  "selfCheckout",
  "updateCheckInterval",
  "doctorOnFirstShell",
  "bootstrap",
  "theme",
  "supportsPlatform",
  "emitsFor",
  "secretScope",
  "makesStep",
  "selectsBy",
  "hooksWith",
  "hasProfile",
  "installs",
  "toolManager",
  "defaultTool",
  "directoryProfileFile",
  "clientOsVariable",
  "sshHintSilencedBy",
  "advisesWith",
  "dependsOn",
  "usesPath",
  "hasCommand",
  "minimumVersion",
  "pinsBun",
  "selectorKind",
  "providesGroup",
  "pinnedVersion",
  "xdgBase",
  "fallback",
  "relativePath",
  "privateOnly",
  "effect",
  "creator",
] as const;
export type PropertyName = (typeof properties)[number];

export type Term =
  | { readonly kind: "iri"; readonly local: string }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "flag"; readonly value: boolean }
  | { readonly kind: "duration"; readonly value: string };

export type Predicate = PropertyName | "label" | "comment";

export interface Triple {
  readonly subject: string;
  readonly predicate: Predicate;
  readonly object: Term;
}

export interface Entity {
  readonly id: string;
  readonly cls: ClassName;
  readonly triples: Triple[];
}

const iri = (local: string): Term => ({ kind: "iri", local });
const text = (value: string): Term => ({ kind: "text", value });
const flag = (value: boolean): Term => ({ kind: "flag", value });

const slug = (value: string): string => value.replaceAll(" ", "-");

class Builder {
  readonly entities: Entity[] = [];
  entity(id: string, cls: ClassName): Entity {
    const made: Entity = { id, cls, triples: [] };
    this.entities.push(made);
    return made;
  }
  add(entity: Entity, predicate: Predicate, object: Term): void {
    entity.triples.push({ subject: entity.id, predicate, object });
  }
  note(entity: Entity, comment: string | null): void {
    if (comment !== null) this.add(entity, "comment", text(comment));
  }
}

interface LoadedProfile {
  readonly id: string;
  readonly selectorKind: string;
  readonly group: string | undefined;
  readonly summary: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

async function loadProfile(dir: string, id: string): Promise<LoadedProfile> {
  const mod: unknown = await import(join(dir, `${id}.ts`));
  if (!isRecord(mod)) throw new Error(`${id}: not a module`);
  const selector = mod["selector"];
  const kind = isRecord(selector) ? selector["kind"] : undefined;
  if (typeof kind !== "string") throw new Error(`${id}: no selector.kind`);
  const commands = mod["commands"];
  const group = isRecord(commands) ? commands["group"] : undefined;
  const about = mod["about"];
  const summary = isRecord(about) ? about["summary"] : undefined;
  if (typeof summary !== "string") throw new Error(`${id}: no about.summary`);
  return {
    id,
    selectorKind: kind,
    group: typeof group === "string" ? group : undefined,
    summary,
  };
}

/** The profile.d files that ship, from the disk; compared with the model's list by `check`. */
export function shippedProfileFiles(root: string): string[] {
  return readdirSync(join(root, "src", "profile.d"))
    .filter((file) => file.endsWith(".ts"))
    .map((file) => file.slice(0, -3))
    .sort();
}

export async function buildOntology(root: string): Promise<Entity[]> {
  const b = new Builder();
  const toolkit = b.entity("workshop", "Toolkit");
  const entry = (cls: ClassName, id: string, name: string) => {
    const e = b.entity(id, cls);
    b.add(e, "name", text(name));
    return e;
  };

  const effects = ws.commandEffects;
  const commandEntities = ws.commandNames.map((name) => {
    const e = entry("Command", `cmd-${slug(name)}`, name);
    b.add(e, "effect", text(effects[name]));
    b.note(e, commandText[name]);
    return e;
  });
  const platformEntities = ws.platforms.map((name) => {
    const e = entry("Platform", `platform-${name}`, name);
    const label = platformText[name];
    if (label !== null) b.add(e, "label", text(label));
    return e;
  });
  const shellEntities = ws.shells.map((name) => {
    const e = entry("ShellTarget", `shell-${name}`, name);
    b.note(e, shellText[name]);
    return e;
  });
  const scopeEntities = ws.secretScopes.map((name) => {
    const e = entry("SecretScope", `scope-${name}`, name);
    b.note(e, secretScopeText[name]);
    return e;
  });
  const stepEntities = ws.stepKinds.map((name) => {
    const e = entry("StepKind", `step-${name}`, name);
    b.note(e, stepKindText[name]);
    return e;
  });
  const selectorEntities = ws.selectorKinds.map((name) => {
    const e = entry("SelectorKind", `selector-${name}`, name);
    b.note(e, selectorKindText[name]);
    if (privateOnlySelectors.includes(name))
      b.add(e, "privateOnly", flag(true));
    return e;
  });
  const hookEntities = ws.hookKinds.map((name) => {
    const e = entry("HookKind", `hook-${name}`, name);
    b.note(e, hookKindText[name]);
    return e;
  });
  const managerEntities = ws.packageManagers.map((name) => {
    const e = entry("PackageManager", `pm-${name}`, name);
    b.note(e, packageManagerText[name]);
    return e;
  });
  const dependencyEntities = Object.entries(ws.dependencies).map(
    ([name, version]) => {
      const e = entry("Dependency", `dep-${name.replace(/^@.*\//, "")}`, name);
      b.add(e, "pinnedVersion", text(version));
      return e;
    },
  );
  const pathEntities = Object.entries(ws.xdgPaths).map(([name, spec]) => {
    const e = entry("XdgPath", `path-${name}`, name);
    b.add(e, "xdgBase", text(spec.base));
    b.add(e, "fallback", text(spec.fallback));
    b.add(e, "relativePath", text(spec.relative));
    b.note(e, pathText[name] ?? null);
    return e;
  });
  const binaries = [
    { name: "oh-my-posh", version: ws.ohMyPosh.version },
    { name: "mise", version: ws.miseRelease.version },
  ].map(({ name, version }) => {
    const e = entry("PinnedBinary", `bin-${name}`, name);
    b.add(e, "pinnedVersion", text(version));
    b.note(e, binaryText[name] ?? null);
    return e;
  });

  const bun = b.entity("bun", "Runtime");
  b.add(bun, "minimumVersion", text(ws.minimumBun));
  const shSource = readFileSync(join(root, "install", "bootstrap.sh"), "utf8");
  const bunPin = /^BUN_VERSION=(\S+)$/m.exec(shSource)?.[1] ?? "unknown";
  const scripts = [
    { id: "bootstrap-sh", path: "install/bootstrap.sh" },
    { id: "bootstrap-ps1", path: "install/bootstrap.ps1" },
  ].map(({ id, path }) => {
    const e = b.entity(id, "BootstrapScript");
    b.add(e, "path", text(path));
    b.add(e, "pinsBun", text(bunPin));
    b.add(e, "idempotent", flag(true));
    return e;
  });
  const theme = b.entity("theme-omp", "Theme");
  b.add(theme, "path", text("src/workshop.omp.json"));

  const profileDir = join(root, "src", "profile.d");
  const profileEntities: Entity[] = [];
  for (const id of shippedProfiles) {
    const loaded = await loadProfile(profileDir, id);
    const e = entry("Profile", `profile-${id}`, id);
    b.add(e, "path", text(`src/profile.d/${id}.ts`));
    b.add(e, "docPath", text(`docs/profiles/${id}.md`));
    b.add(e, "selectorKind", iri(`selector-${loaded.selectorKind}`));
    if (loaded.group !== undefined)
      b.add(e, "providesGroup", text(loaded.group));
    b.note(e, loaded.summary);
    profileEntities.push(e);
  }

  const link = (predicate: PropertyName, targets: readonly Entity[]) => {
    for (const target of targets) b.add(toolkit, predicate, iri(target.id));
  };
  b.add(toolkit, "label", text("Workshop"));
  b.add(
    toolkit,
    "comment",
    text("Shahid Shah's shell and creature comforts for all work at the CLI."),
  );
  b.add(toolkit, "creator", text("Shahid Shah"));
  b.add(toolkit, "path", text("src/workshop.ts"));
  b.add(toolkit, "version", text(ws.cliVersion));
  b.add(toolkit, "idempotent", flag(true));
  b.add(toolkit, "runtime", iri("bun"));
  b.add(
    toolkit,
    "upstream",
    text(`${ws.upstream.owner}/${ws.upstream.repo}@${ws.upstream.ref}`),
  );
  b.add(toolkit, "workspacesVariable", text(ws.workspacesDefaults.variable));
  b.add(toolkit, "workspacesDefault", text(ws.workspacesDefaults.standard));
  b.add(toolkit, "selfCheckout", text(ws.upstream.repo));
  b.add(toolkit, "updateCheckInterval", {
    kind: "duration",
    value: `PT${ws.updateCheckIntervalMs / 3_600_000}H`,
  });
  b.add(toolkit, "doctorOnFirstShell", flag(true));
  link("bootstrap", scripts);
  b.add(toolkit, "theme", iri(theme.id));
  link("supportsPlatform", platformEntities);
  link("emitsFor", shellEntities);
  link("secretScope", scopeEntities);
  link("makesStep", stepEntities);
  link("selectsBy", selectorEntities);
  link("hooksWith", hookEntities);
  link("hasProfile", profileEntities);
  link("installs", binaries);
  b.add(toolkit, "toolManager", iri("bin-mise"));
  for (const tool of Object.keys(ws.defaultTools))
    b.add(toolkit, "defaultTool", text(tool));
  b.add(toolkit, "directoryProfileFile", text(ws.dirProfileFile));
  b.add(toolkit, "clientOsVariable", text("LC_WORKSHOP_OS"));
  b.add(toolkit, "sshHintSilencedBy", text("WORKSHOP_SSH_HINT"));
  link("advisesWith", managerEntities);
  link("dependsOn", dependencyEntities);
  link("usesPath", pathEntities);
  link("hasCommand", commandEntities);
  // Entities print in a stable order: the toolkit first, then by class.
  const order = new Map(classes.map((cls, index) => [cls, index] as const));
  return [...b.entities].sort(
    (a, c) =>
      (a.id === "workshop" ? -1 : 0) - (c.id === "workshop" ? -1 : 0) ||
      (order.get(a.cls) ?? 0) - (order.get(c.cls) ?? 0),
  );
}

const quoteText = (value: string): string =>
  `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`;

function printTerm(term: Term): string {
  switch (term.kind) {
    case "iri":
      return `ws:${term.local}`;
    case "text":
      return quoteText(term.value);
    case "flag":
      return term.value ? "true" : "false";
    case "duration":
      return `${quoteText(term.value)}^^xsd:duration`;
  }
}

const printPredicate = (predicate: Predicate): string =>
  predicate === "label" || predicate === "comment"
    ? `rdfs:${predicate}`
    : `ws:${predicate}`;

/** The Turtle file: the vocabulary, then every entity, grouped by subject. */
export function toTurtle(entities: readonly Entity[]): string {
  const lines: string[] = [
    "# The Workshop as the model of record, generated by tools/gen.ts from src/workshop.ts,",
    "# the profile.d files and model/ontology-text.ts. Do not edit by hand.",
    "",
    "@prefix rdf:  <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
    "@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .",
    `@prefix ws:   <${namespace}> .`,
    "",
    "# ---------- Vocabulary ----------",
    ...classes.map((cls) => `ws:${cls} a rdfs:Class .`),
    ...properties.map((property) => `ws:${property} a rdf:Property .`),
    "",
    "# ---------- The Workshop ----------",
  ];
  let previous: ClassName | undefined;
  for (const entity of entities) {
    if (previous !== undefined && previous !== entity.cls) lines.push("");
    previous = entity.cls;
    const body = entity.triples.map(
      (triple) =>
        `${printPredicate(triple.predicate)} ${printTerm(triple.object)}`,
    );
    const [first, ...rest] = body;
    if (first === undefined) {
      lines.push(`ws:${entity.id} a ws:${entity.cls} .`);
      continue;
    }
    lines.push(
      `ws:${entity.id} a ws:${entity.cls} ;`,
      `    ${first}${rest.length ? " ;" : " ."}`,
      ...rest.map(
        (line, index) =>
          `    ${line}${index === rest.length - 1 ? " ." : " ;"}`,
      ),
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Every `ws:` reference must name an entity that exists; returns the ones that do not. */
export function dangling(entities: readonly Entity[]): string[] {
  const known = new Set(entities.map((entity) => entity.id));
  const problems: string[] = [];
  for (const entity of entities)
    for (const triple of entity.triples)
      if (triple.object.kind === "iri" && !known.has(triple.object.local))
        problems.push(
          `ws:${entity.id} ${triple.predicate} ws:${triple.object.local} (no such entity)`,
        );
  return problems;
}
