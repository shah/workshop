import { code, h, p, quote, table, ul } from "../doc.ts";
import type { SitePage } from "./types.ts";

export const recipes: SitePage = {
  slug: "recipes",
  title: "Recipes",
  summary:
    "Short, copy-and-paste stories for the things people actually do with Workshop.",
  section: "Use",
  doc: [
    h(1, "Recipes"),
    p(`Each recipe starts from a real situation and shows the commands, in order. Every command is safe to run
again, and \`workshop plan\` shows what a change would do before you make it.`),
    h(2, "A new Debian or Ubuntu machine"),
    p(
      `You have a fresh install and a terminal. Make sure \`git\` and \`curl\` are there, then run the installer:`,
    ),
    code(
      "sh",
      `sudo apt-get update && sudo apt-get install -y git curl   # skip if you already have them
curl -fsSL https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.sh | sh`,
    ),
    p(`Open a new terminal and run \`workshop doctor\`. It lists anything still missing (for example \`bubblewrap\`
for Claude Code's sandbox) with the exact \`apt\` command, and it never runs those for you.`),
    h(2, "A Mac"),
    p(`macOS already has \`git\` after \`xcode-select --install\`. Everything else comes through mise into your account,
so you do not need Homebrew for Workshop's tools:`),
    code(
      "sh",
      `xcode-select --install     # once, if git is missing
curl -fsSL https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.sh | sh`,
    ),
    h(2, "Windows 11"),
    p(
      `Use PowerShell. The installer works from a normal (not elevated) window and puts everything under your profile:`,
    ),
    code(
      "powershell",
      `winget install --id Git.Git -e      # once, if git is missing
irm https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.ps1 | iex`,
    ),
    p(`Windows Terminal needs a [Nerd Font](https://www.nerdfonts.com) for the prompt's icons. \`workshop ux fonts install\`
shows the command, and \`workshop doctor\` tells you if Workshop thinks it is missing.`),
    h(2, "Windows plus WSL: the same workshop in both"),
    p(`Install in Windows with the PowerShell command above, then install again inside your WSL distribution with the
Linux command. Each side gets its own tools, and the WSL profile adjusts paths and fonts for you. Run
\`workshop ux fonts installed\` once on the Windows side so the Linux side knows the font is there.`),
    h(2, "A server you log into over SSH"),
    p(`The workshop is as useful on a remote machine as on your laptop. Install it there, then use the SSH helpers to
get rid of passwords:`),
    code(
      "sh",
      `workshop ssh              # how you logged in, and which keys are involved
workshop ssh copy         # the right command to copy your key here, for your laptop's OS
workshop ssh authorize --github your-username   # trust the keys on your GitHub account
workshop ssh harden       # prints the sshd changes that turn passwords off (advice only)`,
    ),
    quote(
      `**Careful** \`harden\` only prints. Test a key login in a second window before you change \`sshd\`, so you cannot lock yourself out.`,
    ),
    h(2, "Your repositories"),
    p(
      `Keep every checkout under one predictable tree, then jump around it by name.`,
    ),
    code(
      "sh",
      `workshop git browse                      # pick from everything you can reach on GitHub and GitLab
workshop git browse --owner my-org       # only one organization
workshop git adopt                       # register checkouts that are already on disk
workshop git clone --all                 # on a new machine: restore every registered repository
cdz agora                                # jump to a checkout by part of its name`,
    ),
    p(`\`browse\` asks \`gh\` and \`glab\`, so their sign-in is the only one involved, and it hides archived repositories,
forks, and anything you already have. \`adopt\` asks about each unregistered checkout one at a time.`),
    h(2, "Several branches or agents at once"),
    p(
      `A single checkout cannot safely hold two pieces of work. Use a worktree for each:`,
    ),
    code(
      "sh",
      `workshop wt new feat/login                 # a sibling folder on a new branch
workshop agent start claude feat/login      # start an agent inside it
workshop wt ls                              # every worktree, with uncommitted and merged markers
workshop wt prune --yes                     # remove the clean ones whose branch was merged`,
    ),
    h(2, "Secrets"),
    code(
      "sh",
      `workshop config set-secret OPENAI_API_KEY   # asked without echo; never on a command line
workshop apply                              # once, so new shells load it`,
    ),
    p(`The value is encrypted with an age key and decrypted by mise. It is exported only into shells that mise activates, and
mise tasks print \`[redacted]\` instead of the value.`),
    h(2, "Tools for one project"),
    p(
      `Per-project tools belong in the project, not in your global list. Put a \`mise.toml\` in the repository:`,
    ),
    code(
      "toml",
      `[tools]
node = "lts"
python = "3.13"

[tasks.test]
run = "bun test"`,
    ),
    p(`Run \`mise trust\` once, and the right versions appear when you enter the folder. Workshop's own tools keep working
even if the project sets \`locked = true\`.`),
    h(2, "Make a machine your own"),
    p(
      `Your personal settings live in one typed file that never goes into Git:`,
    ),
    code(
      "ts",
      `// ~/.config/workshop/workshop.conf.ts
export default {
  path: ["~/bin"],
  aliases: { k: "kubectl", ll: { posix: "ls -alh", pwsh: "Get-ChildItem -Force" } },
  tools: { bat: false, node: "lts" },          // drop one default tool, add one
  prompt: { kind: "oh-my-posh" },              // or { kind: "none" }
} satisfies WorkshopConfig;`,
    ),
    p(
      `Your editor checks it as you type. \`workshop config check\` validates it, and never prints a secret.`,
    ),
    h(2, "Keep a team's laptops alike"),
    table(
      ["You want", "Do this"],
      [
        [
          "The same tools everywhere",
          "Fork the repository and edit the default tool list, or set `tools` in each person's private config.",
        ],
        [
          "Different setups per OS or host",
          "Add a `profile.d/NN-name.ts` file with a typed selector (`distro`, `hostname`, and so on).",
        ],
        [
          "A shared, reviewed setup",
          "Everything descriptive is generated from `model/`, so a pull request changes the code and the docs together.",
        ],
      ],
    ),
    ul(
      `[How it works](../how-it-works/) explains profiles and layers.`,
      `[For agents](../agents/) shows how to let an agent do the setup for you.`,
    ),
  ],
};
