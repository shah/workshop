/** The typed shape of the documentation site (built by tools/site/build.ts). */
import type { Doc } from "../doc.ts";

export type NavSection =
  "Start" | "Understand" | "Use" | "Agents" | "Reference" | "Profiles";

export interface SitePage {
  /** URL folder: `getting-started` is served at `/getting-started/`. */
  readonly slug: string;
  readonly title: string;
  /** One sentence for the page's description and its card. */
  readonly summary: string;
  readonly section: NavSection;
  readonly doc: Doc;
}

export interface Feature {
  readonly icon:
    "terminal" | "shield" | "layers" | "branch" | "bot" | "refresh";
  readonly title: string;
  readonly text: string;
}

export interface Home {
  readonly title: string;
  readonly tagline: string;
  readonly lead: string;
  readonly features: readonly Feature[];
  readonly steps: readonly { readonly title: string; readonly text: string }[];
  /** Cards that link to recipes: the page slug and one line. */
  readonly stories: readonly {
    readonly slug: string;
    readonly title: string;
    readonly text: string;
  }[];
}
