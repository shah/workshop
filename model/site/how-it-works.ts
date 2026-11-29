import { code, h, p, quote, table, ul } from "../doc.ts";
import type { SitePage } from "./types.ts";

export const howItWorks: SitePage = {
  slug: "how-it-works",
  title: "How it works",
  summary:
    "The moving parts of Workshop, the idea behind each, and how they fit together.",
  section: "Understand",
  doc: [
    h(1, "How it works"),
    p(`Workshop is one strictly typed TypeScript program. It does not try to be a package
manager, a dotfile framework, and a shell all at once. It stands on
[mise](https://mise.jdx.dev) for tools and does only the parts mise does not.`),
    h(2, "The big picture"),
    code(
      "mermaid",
      `flowchart TB
  subgraph you[You]
    cfg[Private config<br/>workshop.conf.ts]
    prof[Your own profile.d files]
  end
  subgraph ws[Workshop]
    plan[plan: read-only]
    apply[apply: change]
    doctor[doctor: check]
    shell[workshop shell: init code]
  end
  subgraph mise[mise]
    tools[Tools: Bun, gh, ripgrep, ...]
    envs[Per-project mise.toml]
    secrets[Encrypted secrets]
  end
  cfg --> plan
  prof --> plan
  plan --> apply
  apply --> tools
  apply --> shell
  doctor --> tools
  tools --> term([Your terminal])
  shell --> term
  envs --> term
  secrets --> term`,
    ),
    h(3, "Who does what"),
    table(
      ["mise handles", "Workshop adds"],
      [
        [
          "Installing and pinning tools (Bun, Oh My Posh, gh, ripgrep, fd, bat, fzf, eza, zoxide, atuin)",
          "One startup block per shell, and a prompt that works the same in all of them",
        ],
        [
          "Loading each project's `mise.toml` after you trust it",
          'Per-machine profiles that say "on Fedora do this, on this laptop do that"',
        ],
        [
          "Decrypting your secrets file",
          "Typed config, with your editor catching mistakes before they run",
        ],
        [
          "Tasks and environments for a project",
          "SSH helpers, Git checkouts and worktrees, settings for Claude Code and Codex",
        ],
      ],
    ),
    h(2, "Plan, then apply"),
    p(`Every change goes through the same two steps. \`plan\` is read-only: it prints each
change it would make. \`apply\` makes them, and a second \`apply\` finds nothing to do and says
**No changes needed.** That is the whole safety story: you can always look first, and you can
always run it again.`),
    code(
      "mermaid",
      `flowchart TB
  A[Read your config and profiles] --> B[Work out the desired state]
  B --> C{Differs from the machine?}
  C -- no --> D([No changes needed])
  C -- yes --> E[Show each change]
  E --> F{You agree?}
  F -- no --> G([Nothing touched])
  F -- yes --> H[Apply, then re-check]
  H --> D`,
    ),
    h(2, "Minimal shell pollution"),
    p(`Your startup file gets exactly one marked block. It runs \`workshop shell <your shell>\` and evaluates
what it prints. Everything else (the \`PATH\` entries, aliases, prompt, and mise's activation) is generated when the shell starts, and
only when it is missing. Delete the block and your shell is back to how it was.`),
    code(
      "sh",
      `# the whole footprint, in ~/.bashrc
# >>> workshop >>>
eval "$(workshop shell bash --greet)"
# <<< workshop <<<`,
    ),
    h(2, "Profiles: one repository, many machines"),
    p(`A profile is a small TypeScript file with a typed **selector** ("this is Fedora", "this is WSL", "this
hostname") and a typed **contribution** (aliases, tools, settings, hooks). Workshop picks up every
matching file and merges them in a fixed order, so you can see exactly why a setting has the value it has.`),
    code(
      "mermaid",
      `flowchart TB
  A[Built-in defaults] --> B[Profiles shipped in src/profile.d]
  B --> C[Your workshop.conf.ts]
  C --> D[Your private profile.d]
  D --> E([Effective settings])`,
    ),
    p(
      `Later layers win. \`workshop plan --explain\` shows which layer set each value.`,
    ),
    h(2, "Where things live"),
    p(`Workshop follows the XDG Base Directory conventions on every OS, including macOS and Windows,
so the layout is the same everywhere:`),
    table(
      ["Folder", "Holds"],
      [
        [
          "`$XDG_CONFIG_HOME/workshop`",
          "Your private, typed config and your own profiles. Never in Git.",
        ],
        [
          "`$XDG_DATA_HOME/workshop`",
          "The installed command, the prompt theme, shipped profiles.",
        ],
        [
          "`$XDG_STATE_HOME/workshop`",
          "The install receipt and small bits of state (for example when it last checked for updates).",
        ],
        ["`$XDG_CACHE_HOME/workshop`", "Downloads you can delete at any time."],
        [
          "`$WORKSPACES_HOME`",
          "Your Git checkouts, as `<host>/<owner>/<repo>`.",
        ],
      ],
    ),
    h(2, "Your repositories"),
    p(`Checkouts live in one predictable tree, so you can find any repository by its address and the prompt can
show where you are:`),
    code(
      "text",
      `~/workspaces/
├── github.com/
│   ├── shah/workshop
│   └── your-org/your-app
├── gitlab.com/
│   └── team/subgroup/service
└── local/
    └── scratch`,
    ),
    p(`Three commands keep the registry honest: \`workshop git browse\` finds repositories you can reach,
\`workshop git adopt\` registers checkouts already on disk, and \`workshop git clone --all\` restores them
on a new machine. When you are inside the tree, the prompt shows the host's icon and \`owner/repo\`.`),
    h(2, "Secrets"),
    p(`Secrets are encrypted with age and decrypted by mise, not by Workshop. The value is read without echo
and never appears on a command line. Workshop never signs you in anywhere: for GitHub, Codex or Claude it only tells
you whether you are signed in and which command to run.`),
    quote(`**Note** Workshop is careful about what it will not do. It never installs system packages (it prints
the command instead), never runs \`sudo\` for you, and never edits a file it did not mark as its own.`),
    h(2, "Working with AI agents"),
    p(`Agents run in shells too. When a shell is started by an agent, Workshop leaves out the human comforts
(greetings, the prompt, shell shortcuts that need a terminal) and offers a read-only
command interface instead. [For agents](../agents/) covers it.`),
    ul(
      `\`workshop context --json\` tells an agent where it is: operating system, shell, tools, Git state, problems.`,
      `\`workshop commands --json\` lists every command and what it does to the machine.`,
      `\`workshop mcp\` serves the read-only commands to any MCP client.`,
      `\`workshop agent start\` begins a coding agent on its own branch, in its own worktree.`,
    ),
  ],
};
