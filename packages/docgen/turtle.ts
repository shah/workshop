/**
 * turtle: typed triples, rendered as Turtle.
 *
 * A vocabulary is two closed lists of names (classes and properties). An
 * `Entity` can only have a class from the list and a triple can only use a
 * property from the list, so a typo is a compile error, not a dangling term
 * in a file nobody reads. Object terms are a closed union, so rendering is an
 * exhaustive switch. `dangling` finds references to entities that do not exist.
 *
 * Generic over the vocabulary: `Entity<ClassName, PropertyName>`.
 */
export type Term =
  | { readonly kind: "iri"; readonly local: string }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "flag"; readonly value: boolean }
  | { readonly kind: "duration"; readonly value: string };

export const iri = (local: string): Term => ({ kind: "iri", local });
export const text = (value: string): Term => ({ kind: "text", value });
export const flag = (value: boolean): Term => ({ kind: "flag", value });
export const duration = (value: string): Term => ({ kind: "duration", value });

/** `label` and `comment` come from RDFS; every other predicate is the vocabulary's own. */
export type Predicate<P extends string> = P | "label" | "comment";

export interface Triple<P extends string> {
  readonly subject: string;
  readonly predicate: Predicate<P>;
  readonly object: Term;
}

export interface Entity<C extends string, P extends string> {
  readonly id: string;
  readonly cls: C;
  readonly triples: Triple<P>[];
}

/** Collects entities in the order they are made. */
export class Builder<C extends string, P extends string> {
  readonly entities: Entity<C, P>[] = [];
  entity(id: string, cls: C): Entity<C, P> {
    const made: Entity<C, P> = { id, cls, triples: [] };
    this.entities.push(made);
    return made;
  }
  add(entity: Entity<C, P>, predicate: Predicate<P>, object: Term): void {
    entity.triples.push({ subject: entity.id, predicate, object });
  }
  /** An `rdfs:comment`, or nothing for null. */
  note(entity: Entity<C, P>, comment: string | null): void {
    if (comment !== null) this.add(entity, "comment", text(comment));
  }
}

export interface Vocabulary<C extends string, P extends string> {
  /** The prefix used in the file, e.g. `ws`. */
  readonly prefix: string;
  readonly namespace: string;
  readonly classes: readonly C[];
  readonly properties: readonly P[];
  /** `#` comment lines at the top of the file. */
  readonly header: readonly string[];
  /** The heading above the entities. */
  readonly section: string;
}

const quoteText = (value: string): string =>
  `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`;

function printTerm(term: Term, prefix: string): string {
  switch (term.kind) {
    case "iri":
      return `${prefix}:${term.local}`;
    case "text":
      return quoteText(term.value);
    case "flag":
      return term.value ? "true" : "false";
    case "duration":
      return `${quoteText(term.value)}^^xsd:duration`;
    default:
      return assertNever(term);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}

/** The Turtle file: the vocabulary, then every entity, grouped by subject. */
export function toTurtle<C extends string, P extends string>(
  entities: readonly Entity<C, P>[],
  vocabulary: Vocabulary<C, P>,
): string {
  const { prefix } = vocabulary;
  const predicate = (name: Predicate<P>): string =>
    name === "label" || name === "comment"
      ? `rdfs:${name}`
      : `${prefix}:${name}`;
  const lines: string[] = [
    ...vocabulary.header,
    "",
    "@prefix rdf:  <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
    "@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .",
    `@prefix ${`${prefix}:`.padEnd(6)}<${vocabulary.namespace}> .`,
    "",
    "# ---------- Vocabulary ----------",
    ...vocabulary.classes.map((cls) => `${prefix}:${cls} a rdfs:Class .`),
    ...vocabulary.properties.map(
      (property) => `${prefix}:${property} a rdf:Property .`,
    ),
    "",
    `# ---------- ${vocabulary.section} ----------`,
  ];
  let previous: C | undefined;
  for (const entity of entities) {
    if (previous !== undefined && previous !== entity.cls) lines.push("");
    previous = entity.cls;
    const body = entity.triples.map(
      (triple) =>
        `${predicate(triple.predicate)} ${printTerm(triple.object, prefix)}`,
    );
    const [first, ...rest] = body;
    if (first === undefined) {
      lines.push(`${prefix}:${entity.id} a ${prefix}:${entity.cls} .`);
      continue;
    }
    lines.push(
      `${prefix}:${entity.id} a ${prefix}:${entity.cls} ;`,
      `    ${first}${rest.length ? " ;" : " ."}`,
      ...rest.map(
        (line, index) =>
          `    ${line}${index === rest.length - 1 ? " ." : " ;"}`,
      ),
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Every reference must name an entity that exists; returns the ones that do not. */
export function dangling<C extends string, P extends string>(
  entities: readonly Entity<C, P>[],
  prefix: string,
): string[] {
  const known = new Set(entities.map((entity) => entity.id));
  const problems: string[] = [];
  for (const entity of entities)
    for (const triple of entity.triples)
      if (triple.object.kind === "iri" && !known.has(triple.object.local))
        problems.push(
          `${prefix}:${entity.id} ${triple.predicate} ${prefix}:${triple.object.local} (no such entity)`,
        );
  return problems;
}
