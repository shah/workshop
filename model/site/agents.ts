import { code, h, ol, p, quote, table, ul } from "../doc.ts";
import type { SitePage } from "./types.ts";

export const agents: SitePage = {
  slug: "agents",
  title: "For agents",
  summary:
    "Set up your own workshop, or hand the job to an AI agent that follows the rules.",
  section: "Agents",
  doc: [
    h(1, "For agents"),
    p(`This page is for two readers. If you are a person, it shows how to let an AI coding agent set up a workshop for
you, and how Workshop keeps that safe. If you are an agent, it tells you what to run, what to read, and what never to do.`),
    h(2, "Ask an agent to set up your machine"),
    p(
      `Paste this to Claude Code, Codex or any agent that has a shell on the machine:`,
    ),
    code(
      "text",
      `Set up this machine with Workshop (https://shah.github.io/workshop/).
1. Run the installer for this operating system from the Getting started page.
2. Run \`workshop doctor\`, and tell me every missing tool with the exact command that installs it.
3. Run \`workshop plan\` and show me the result before running \`workshop apply\`.
Do not sign in to anything for me, and do not run sudo; give me the command instead.`,
    ),
    p(
      `The two guardrails in that prompt are the same ones Workshop enforces: a person decides what changes, and sign-ins stay with the person.`,
    ),
    h(2, "If you are an agent: read this first"),
    ol(
      `Run \`workshop context --json\` once. It reports the operating system, shell, tools, Git state, workspaces folder and any problems, each with what to do.`,
      `Run \`workshop commands --json\` to see every command, its options, and its effect (\`query\`, \`change\`, \`advice\`, \`emit\`, \`run\`).`,
      `Prefer \`plan\` before \`apply\`. \`plan\` changes nothing, and a second \`apply\` reports "No changes needed."`,
      `Use the read-only tools when you can: \`workshop mcp\` serves every \`query\` command over the Model Context Protocol.`,
      `Give each agent its own worktree: \`workshop wt new feat/x\`, then \`workshop agent start claude feat/x\`.`,
    ),
    table(
      ["Exit code", "Meaning"],
      [
        ["0", "Success."],
        ["1", "Failure (for `doctor`: something required is missing)."],
        ["2", "You used the command wrongly."],
      ],
    ),
    h(2, "Rules that keep it safe"),
    ul(
      `**Never type or store a secret.** The person signs in. \`workshop config set-secret\` reads from a hidden prompt or \`--stdin\`.`,
      `**Do not trust profiles.** \`workshop profile allow\` refuses when an agent is detected, because trusting a \`mise.toml\` runs code as the person.`,
      `**Keep changes narrow.** Change one thing, run \`workshop plan\`, then \`workshop apply\`. Do not widen access to make something pass.`,
      `**Check mise first.** Before building a feature, see whether [mise](https://mise.jdx.dev) already does it.`,
    ),
    quote(`**Note** When a shell is started by an agent (Claude Code, Codex, Cursor, or \`WORKSHOP_AGENT=1\`), Workshop turns off the prompt,
the colorful listings and the greetings, and sets \`GIT_PAGER=cat\` and \`GIT_TERMINAL_PROMPT=0\`, so the output you read is plain and never waits for a keypress.`),
    h(2, "Build your own workshop"),
    p(
      `You do not need to fork anything to make Workshop yours. There are three levels, from lightest to heaviest:`,
    ),
    table(
      ["Level", "What you do", "Good for"],
      [
        [
          "1. Private config",
          "Edit `~/.config/workshop/workshop.conf.ts`: aliases, paths, tools, the prompt.",
          "Personal taste on one machine.",
        ],
        [
          "2. Your own profiles",
          "Add files to `~/.config/workshop/profile.d/` with a typed selector.",
          "Per-OS, per-host or per-role differences.",
        ],
        [
          "3. A fork",
          "Fork the repository; edit `src/profile.d/`, the default tools and `model/`.",
          "A team standard, or a different philosophy.",
        ],
      ],
    ),
    p(`A profile is a typed file. This one adds an alias only on Fedora:`),
    code(
      "ts",
      `// ~/.config/workshop/profile.d/50-fedora.ts
import type { Contribution, Selector } from "../workshop.auto.d.ts";

export const selector = { kind: "distro", id: "fedora" } satisfies Selector;
export const config = {
  aliases: { dnfu: "sudo dnf upgrade --refresh" },
} satisfies Contribution;`,
    ),
    p(
      `\`workshop profile catalog\` lists every profile and whether it applies here, and \`workshop plan --explain\` says which one set each value.`,
    ),
    h(2, "How the documentation stays true"),
    p(`The pages you are reading, the README, \`AGENTS.md\`, the specification and the ontology are all generated from typed
models in \`model/\`. CI fails when a generated file is stale, so the documentation cannot drift from the code. If you fork it,
you inherit that.`),
    ul(
      `The full [reference](../reference/) lists every command and setting.`,
      `The [specification](../specification/) lists every requirement.`,
      `[AGENTS.md](https://github.com/shah/workshop/blob/main/AGENTS.md) holds the rules for working on Workshop itself.`,
    ),
  ],
};
