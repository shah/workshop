/** The documentation site: the home page and every page, in reading order. */
import { guideDoc } from "../guide.ts";
import { guides } from "../guides/index.ts";
import { manual } from "../docs/manual.ts";
import { spec } from "../docs/spec.ts";
import { agents } from "./agents.ts";
import { gettingStarted } from "./getting-started.ts";
import { howItWorks } from "./how-it-works.ts";
import { recipes } from "./recipes.ts";
import type { Home, NavSection, SitePage } from "./types.ts";

export const sections: readonly NavSection[] = [
  "Start",
  "Understand",
  "Use",
  "Agents",
  "Reference",
  "Profiles",
];

export const home: Home = {
  title: "Your workshop, on any machine",
  lead: `A fast prompt, a sensible shell, the right developer tools and a tidy place for your repositories. **One command** sets it up on Linux, macOS, WSL and Windows 11, with no \`sudo\`, and it is safe to run again.`,
  tagline:
    "A thin, typed layer over mise, for the parts of a good command line that mise leaves to you.",
  features: [
    {
      icon: "terminal",
      title: "A shell that feels finished",
      text: "One marked startup block for bash, zsh, fish and PowerShell: a prompt with Git status, `z`-style jumping, fuzzy history, and colorful listings.",
    },
    {
      icon: "refresh",
      title: "Safe to run again, always",
      text: "`plan` shows every change first. A second `apply` finds nothing to do. Delete one block and your shell is as it was.",
    },
    {
      icon: "layers",
      title: "Built on mise",
      text: "mise installs and pins your tools, loads each project's `mise.toml`, and decrypts your secrets. Workshop adds only what mise does not.",
    },
    {
      icon: "branch",
      title: "Your repositories, in one tree",
      text: "`workshop git browse` lists what you can reach on GitHub and GitLab; `adopt` registers what is on disk; the prompt shows where you are.",
    },
    {
      icon: "bot",
      title: "Agent-ready",
      text: "A read-only MCP server, `--json` everywhere, a worktree per agent, and guardrails so agents never sign in or trust code for you.",
    },
    {
      icon: "shield",
      title: "Typed, so it stays honest",
      text: "Strict TypeScript from the CLI to these pages. Your config is checked by your editor, and the docs are generated, so they match the code.",
    },
  ],
  steps: [
    {
      title: "Run one command",
      text: "Paste the install line for your system. It needs `git` and a terminal, nothing else.",
    },
    {
      title: "Open a new terminal",
      text: "You get the prompt, the tools and the shortcuts. `workshop doctor` tells you anything that is still missing, with the exact fix.",
    },
    {
      title: "Make it yours",
      text: "Edit one typed config file, add a profile for a machine, and `workshop update` keeps everything current.",
    },
  ],
  stories: [
    {
      slug: "recipes/#a-new-debian-or-ubuntu-machine",
      title: "A fresh Debian or Ubuntu box",
      text: "Install, run `doctor`, and be productive in minutes.",
    },
    {
      slug: "recipes/#windows-11",
      title: "Windows 11 and WSL",
      text: "The same workshop on both sides of the fence.",
    },
    {
      slug: "recipes/#a-server-you-log-into-over-ssh",
      title: "A remote server",
      text: "Install it over SSH and retire passwords.",
    },
    {
      slug: "recipes/#your-repositories",
      title: "All your repositories",
      text: "Browse, adopt and jump to them by name.",
    },
    {
      slug: "agents/",
      title: "Let an agent do it",
      text: "A prompt to paste, and the rules the agent follows.",
    },
    {
      slug: "how-it-works/",
      title: "See how it works",
      text: "Diagrams of the installer, plan and apply, and profiles.",
    },
  ],
};

const profilePages: SitePage[] = Object.values(guides).map((guide) => ({
  slug: `profiles/${guide.id}`,
  title: guide.title.replace(/^[^:]*:\s*/, ""),
  summary: `The ${guide.id} profile: what it is, when it applies, and how to turn it off.`,
  section: "Profiles",
  doc: guideDoc(guide),
}));

export const pages: readonly SitePage[] = [
  gettingStarted,
  howItWorks,
  recipes,
  agents,
  {
    slug: "reference",
    title: "Reference",
    summary: "Every command, setting and behavior, in one searchable page.",
    section: "Reference",
    doc: manual,
  },
  {
    slug: "specification",
    title: "Specification",
    summary: "Every numbered requirement Workshop is built and tested against.",
    section: "Reference",
    doc: spec,
  },
  ...profilePages,
];
