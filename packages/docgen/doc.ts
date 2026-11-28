/**
 * The document algebra. Every generated Markdown file in this repository is
 * a `Doc` rendered by `render`. A document is a list of blocks, and a block
 * is one of a closed set of shapes, so a renderer or a checker that forgets
 * one fails to compile (see `assertNever`).
 *
 * Inline Markdown (emphasis, code spans, links) stays inside the text of a
 * block; the structure around it is typed.
 *
 * Part of docgen (packages/docgen): `doc.ts` the algebra and renderer,
 * `sync.ts` writing and checking generated files, `turtle.ts` typed triples
 * rendered as Turtle. No dependency on the rest of the repository.
 */

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface Item {
  readonly text: string;
  readonly children: readonly Block[];
}

export type Block =
  | {
      readonly kind: "heading";
      readonly level: HeadingLevel;
      readonly text: string;
    }
  | { readonly kind: "paragraph"; readonly text: string }
  | {
      readonly kind: "list";
      readonly ordered: boolean;
      readonly items: readonly Item[];
    }
  | { readonly kind: "code"; readonly lang: string; readonly text: string }
  | {
      readonly kind: "table";
      readonly head: readonly string[];
      readonly rows: readonly (readonly string[])[];
    }
  | { readonly kind: "quote"; readonly text: string }
  | {
      readonly kind: "requirement";
      readonly id: RequirementId;
      readonly text: string;
    };

/** `FR-001`, `FR-077`: a numbered requirement of the specification. */
export type RequirementId = `FR-${number}`;

export type Doc = readonly Block[];

export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}

// Builders: the only way model files make blocks.
export const h = (level: HeadingLevel, text: string): Block => ({
  kind: "heading",
  level,
  text,
});
export const p = (text: string): Block => ({ kind: "paragraph", text });
export const quote = (text: string): Block => ({ kind: "quote", text });
export const code = (lang: string, text: string): Block => ({
  kind: "code",
  lang,
  text,
});
export const item = (text: string, ...children: Block[]): Item => ({
  text,
  children,
});
export const ul = (...items: (string | Item)[]): Block => ({
  kind: "list",
  ordered: false,
  items: items.map((i) => (typeof i === "string" ? item(i) : i)),
});
export const ol = (...items: (string | Item)[]): Block => ({
  kind: "list",
  ordered: true,
  items: items.map((i) => (typeof i === "string" ? item(i) : i)),
});
export const fr = (id: RequirementId, text: string): Block => ({
  kind: "requirement",
  id,
  text,
});
export const table = (
  head: readonly string[],
  rows: readonly (readonly string[])[],
): Block => ({ kind: "table", head, rows });

function indent(text: string, first: string, rest: string): string {
  return text
    .split("\n")
    .map((line, index) => {
      const prefix = index === 0 ? first : rest;
      return line === "" ? prefix.trimEnd() : prefix + line;
    })
    .join("\n");
}

function renderTable(
  head: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  const widths = head.map((cell, column) =>
    Math.max(3, cell.length, ...rows.map((row) => (row[column] ?? "").length)),
  );
  const line = (cells: readonly string[]) =>
    `| ${widths.map((width, column) => (cells[column] ?? "").padEnd(width)).join(" | ")} |`;
  return [
    line(head),
    `| ${widths.map((width) => "-".repeat(width)).join(" | ")} |`,
    ...rows.map(line),
  ].join("\n");
}

function renderItems(ordered: boolean, items: readonly Item[]): string {
  return items
    .map((entry, index) => {
      const marker = ordered ? `${index + 1}. ` : "- ";
      const rest = " ".repeat(marker.length);
      const head = indent(entry.text, marker, rest);
      if (entry.children.length === 0) return head;
      return `${head}\n\n${indent(renderBlocks(entry.children), rest, rest)}`;
    })
    .join("\n");
}

function renderBlock(block: Block): string {
  switch (block.kind) {
    case "heading":
      return `${"#".repeat(block.level)} ${block.text}`;
    case "paragraph":
      return block.text;
    case "quote":
      return indent(block.text, "> ", "> ");
    case "code":
      return `\`\`\`${block.lang}\n${block.text}\n\`\`\``;
    case "list":
      return renderItems(block.ordered, block.items);
    case "table":
      return renderTable(block.head, block.rows);
    case "requirement":
      return indent(`**${block.id}**: ${block.text}`, "- ", "  ");
    default:
      return assertNever(block);
  }
}

/** Blocks as Markdown. Requirements that follow each other form one tight list. */
export function renderBlocks(blocks: readonly Block[]): string {
  let out = "";
  blocks.forEach((block, index) => {
    const previous = blocks[index - 1];
    const separator =
      index === 0
        ? ""
        : previous?.kind === "requirement" && block.kind === "requirement"
          ? "\n"
          : "\n\n";
    out += separator + renderBlock(block);
  });
  return out;
}

/** What a generated file says about the thing that generated it. */
export interface Generator {
  /** The script that writes the file, e.g. `tools/gen.ts`. */
  readonly tool: string;
  /** What to run after changing the model, e.g. `bun run gen`. */
  readonly command: string;
}

/** A Doc as Markdown, with a banner saying where it came from. */
export function render(doc: Doc, source: string, generator: Generator): string {
  const banner = `<!-- Generated from ${source} by ${generator.tool}. Do not edit by hand: change the model and run \`${generator.command}\`. -->`;
  return `${banner}\n\n${renderBlocks(doc)}\n`;
}
