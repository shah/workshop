/** Every generated Markdown document that is not a profile guide. */
import type { Doc } from "../doc.ts";
import { agents } from "./agents.ts";
import { readme } from "./readme.ts";
import { spec } from "./spec.ts";

export interface Page {
  /** Path in the repository, relative to its root. */
  readonly path: string;
  /** The model file the page is generated from. */
  readonly source: string;
  readonly doc: Doc;
}

export const pages: readonly Page[] = [
  { path: "README.md", source: "model/docs/readme.ts", doc: readme },
  { path: "AGENTS.md", source: "model/docs/agents.ts", doc: agents },
  { path: "specs/001-workshop/spec.md", source: "model/docs/spec.ts", doc: spec },
];
