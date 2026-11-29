import { code, h, ol, p, quote, table, ul } from "../doc.ts";
import type { SitePage } from "./types.ts";

export const gettingStarted: SitePage = {
  slug: "getting-started",
  title: "Getting started",
  summary:
    "Install Workshop in one command, see what it changed, and take your first steps.",
  section: "Start",
  doc: [
    h(1, "Getting started"),
    p(`Install Workshop with one command, look around, and be productive in a few
minutes. You need nothing but \`git\` and a terminal. You do not need \`sudo\`
or administrator rights, because everything goes into your own account.`),
    h(2, "Install"),
    p("**Linux, WSL or macOS**"),
    code(
      "sh",
      "curl -fsSL https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.sh | sh",
    ),
    p("**Windows 11** (PowerShell)"),
    code(
      "powershell",
      "irm https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.ps1 | iex",
    ),
    p(`When it finishes, **open a new terminal**. The installer changes your shell's
startup file, and a new terminal is the cleanest way to pick that up.`),
    quote(`**Tip** If \`git\` is missing, the installer stops and prints the exact command
for your system (for example \`sudo apt-get install -y git\`, or \`winget install --id Git.Git -e\`).
Run it, then run the installer again.`),
    h(2, "What the installer does"),
    p(`The installer is small on purpose. It makes sure there is a recent enough
[Bun](https://bun.sh) to run Workshop, gets Workshop itself, and lets Workshop do the rest.`),
    code(
      "mermaid",
      `flowchart LR
  A([You run the installer]) --> B{mise already installed?}
  B -- yes --> D[Use it as it is]
  B -- no --> C[Download a pinned mise,<br/>check its SHA-256]
  C --> D
  D --> E[mise installs the latest Bun]
  E --> F[Clone Workshop into<br/>your workspaces folder]
  F --> G[workshop apply]
  G --> H([New terminal: prompt, tools, aliases])`,
    ),
    ol(
      `**mise.** If you already have a new enough [mise](https://mise.jdx.dev), it is used as it is and never installed twice. Otherwise the installer downloads one pinned release and verifies its checksum before running it.`,
      `**Bun.** mise installs the latest Bun into your account. A Bun you already have (1.4 or newer) is used instead.`,
      `**Workshop.** The repository is cloned to \`~/workspaces/github.com/shah/workshop\` (or \`~/Work/…\` on Omarchy), or fast-forwarded if it is already there and clean.`,
      `**apply.** Workshop shows what it will change, then changes it: your shell startup block, the prompt, your tools, and your agent settings.`,
    ),
    h(2, "Your first five minutes"),
    code(
      "sh",
      `workshop doctor        # what is installed, what is missing, and the exact command to fix it
cdz fleet             # jump to a checkout by a piece of its name (after you have visited it once)
workshop git browse   # pick repositories you can reach on GitHub or GitLab, and register them
workshop git adopt    # register checkouts that are already under your workspaces folder
workshop plan         # read-only: what would \`apply\` change right now?`,
    ),
    p(`\`shop\` is a shorter name for \`workshop\`. The documentation uses the full name
so it is always clear what you are running.`),
    h(2, "What changed on your machine"),
    p(`Workshop writes to a small, predictable set of places, all inside your home folder
and all following the XDG folder conventions on every operating system:`),
    table(
      ["What", "Where"],
      [
        ["The command", "`~/.local/bin/workshop` (and `shop`)"],
        [
          "Your private settings (never in Git)",
          "`~/.config/workshop/workshop.conf.ts`",
        ],
        [
          "A tool list that mise installs",
          "`~/.config/mise/conf.d/workshop.toml`",
        ],
        [
          "One marked block in your shell startup file",
          "`~/.bashrc`, `~/.zshrc`, your PowerShell profile, or fish's `conf.d`",
        ],
        ["Your repositories", "`~/workspaces/<host>/<owner>/<repo>`"],
      ],
    ),
    p(
      `Delete the marked block and your shell is exactly as it was. [How it works](../how-it-works/) explains each piece.`,
    ),
    h(2, "Keeping it current"),
    code(
      "sh",
      `workshop update       # fetch, preview, ask, fast-forward, apply
workshop update --check # only say whether something newer exists`,
    ),
    p(`Your shell checks quietly once an hour and tells you when an update is waiting.
Every update shows you the plan first, and it refuses to touch a checkout that
has uncommitted changes.`),
    h(2, "Taking it off"),
    code(
      "sh",
      `workshop uninstall          # list what would be removed
workshop uninstall --yes    # remove it`,
    ),
    p(`The uninstall output also tells you how to remove the tools mise installed, if you want
those gone too. Your private config is kept unless you add \`--purge\`.`),
    h(2, "If something looks wrong"),
    ul(
      `**Icons show as boxes.** Your terminal font needs a [Nerd Font](https://www.nerdfonts.com). Run \`workshop ux fonts\` to see the steps for your system.`,
      `**"mise is too old".** Update it (\`mise self-update\`) or remove the old one; Workshop will install its own.`,
      `**A tool is missing.** \`workshop doctor\` prints the command that installs it on your distribution.`,
      `**You want to see what Workshop is about to do.** \`workshop plan\` changes nothing, and \`workshop plan --explain\` says why.`,
    ),
  ],
};
