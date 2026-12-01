/**
 * The words of the ontology: what each controlled value means. The keys come
 * from the code (`src/workshop.ts`), so a value added there fails to compile
 * here until it is described, and a stale description fails too.
 */
import type {
  CommandName,
  PackageManager,
  Platform,
  Shell,
  StepKind,
  hookKinds,
  selectorKinds,
} from "../src/workshop.ts";

export type SelectorKindName = (typeof selectorKinds)[number];
export type HookKindName = (typeof hookKinds)[number];

export const commandText: Readonly<Record<CommandName, string | null>> = {
  plan: "Read-only: the steps apply would take.",
  whoami: "Print the facts profile.d selectors match against.",
  apply: "Converge to the desired state; a second run changes nothing.",
  doctor: "Detect tools and advise installs; never installs.",
  commands:
    "Every command with its effect on the machine (query, change, advice, emit, run) and whether it takes --json.",
  context:
    "One call that says where you are: OS, shell, tools, git state, profiles, sandbox, problems. --json for agents.",
  shell:
    "Print init code for one shell. With --greet (what startup files pass), also run doctor on the first shell of each version and the hourly background update check.",
  "config path": null,
  "config check": null,
  "config edit": null,
  "config set-secret": null,
  "git root": null,
  "git add": null,
  "git adopt": null,
  "git browse": null,
  "git list": null,
  "git path": null,
  "git clone": null,
  "git update": null,
  "git remove": null,
  "ssh status":
    "Show this session: how you logged in, where from, and the keys involved. The default ssh command.",
  "ssh keys": "List the public keys in ~/.ssh with fingerprints.",
  "ssh new": "Create an ed25519 key when none exists.",
  "ssh copy":
    "Show how to copy a public key to this machine from Linux, macOS or Windows; just the client's OS when it is known.",
  "ssh authorize":
    "Add a public key (a file, stdin, or github.com/<user>.keys) to authorized_keys, idempotently.",
  "ssh authorized": "List the keys that can log in here.",
  "ssh test": "Check that key login works to a target.",
  "ssh harden":
    "Advice only: print the sshd changes that turn off password login. Never runs them.",
  "ssh discover":
    "Find SSH servers on the LAN (neighbour table, configured subnets, a UniFi console) and, with --add on Windows, write one Windows Terminal profile each as a fragment that leaves settings.json alone.",
  "ssh host add": "Write one marked Host block to ~/.ssh/config.",
  "ssh host list": "List the Host blocks workshop wrote.",
  "ssh host remove": "Remove one Host block workshop wrote.",
  "profile list":
    "The mise config files that apply here and whether mise trusts them. Alias ls. The default profile command.",
  "profile catalog":
    "List the profile.d profiles: what each is, whether it applies to this machine and why, how to turn it on (the package command for this machine) and use it, with a link to its guide on GitHub; with a name, one in full; --docs prints its guide; --active, --json.",
  "profile allow":
    "Read a mise.toml, then have mise trust it. Refused for an agent. Alias: safe.",
  "profile deny": "Stop trusting a mise.toml.",
  "profile init": "Create a mise.toml in this directory; never overwrites.",
  "ux fonts status":
    "Show whether your terminal has a Nerd Font and how workshop knows.",
  "ux fonts installed":
    "Record that your terminal shows the prompt icons correctly.",
  "ux fonts missing": "Record that your terminal has no Nerd Font.",
  "ux fonts reset": "Forget your answer; doctor shows unknown.",
  "ux fonts install": "Show, or with --run do, oh-my-posh font install Meslo.",
  update:
    "Fetch the install checkout, preview the plan from a temporary worktree, fast-forward it, then apply from it.",
  pins: "List the pinned versions (mise and the npm packages) and, with --online, which have a newer release. Anonymous lookups; never edits a pin.",
  mcp: "Serve every read-only command (query, no required arguments) as MCP tools over stdio for agents. Each tool takes no arguments, so a client cannot steer what runs.",
  signin:
    "Who is signed in (GitHub, Codex, Claude, ssh-agent) and the command to sign in. Never sees a secret.",
  undo: "Put back the files the last apply changed (a created file is removed); tools it installed stay installed.",
  fix: "Make the few doctor findings that one confirmation can fix (Windows long paths, through Windows\'s own confirmation); previews nothing it cannot do.",
  usage:
    "Per-command runs, failures and average time from the local usage records. --json for scripts.",
  "telemetry status":
    "Whether local usage records are kept, and how many. Nothing leaves the machine.",
  "telemetry on": "Keep local usage records (the default).",
  "telemetry off": "Stop keeping usage records.",
  "telemetry clear": "Delete every usage record.",
  osq: "Ask osquery about this machine: run a query, or pick a table with fzf (previewing its columns); bat colors the answer. Needs osqueryi.",
  "agent status":
    "Which agent CLIs are installed and whether one is driving this shell.",
  "agent start":
    "Create or find a branch worktree and start claude or codex there. Refused when an agent is already driving.",
  "wt new":
    "Create or find the git worktree for a branch at <repo>.wt/<branch>.",
  "wt ls": "List the repository's worktrees with dirty and merged markers.",
  vscode:
    "Fill VS Code user settings (Nerd Font terminal, shell integration, scrollback, final newline) that you have not set, and list missing recommended extensions. Previews unless --yes; over SSH it fills the server's Machine settings.",
  "wt prune":
    "Remove clean worktrees whose remote branch was deleted. Previews unless --yes.",
  uninstall:
    "Remove workshop: startup blocks, launcher, installed copy, state and cache. Previews unless --yes; --purge also deletes the private config.",
  test: "Self-test in a temporary HOME.",
};

export const platformText: Readonly<Record<Platform, string | null>> = {
  linux: "Linux, any distribution",
  wsl: "Windows Subsystem for Linux",
  macos: "macOS",
  windows: "Windows 11 and later",
};

export const stepKindText: Readonly<Record<StepKind, string | null>> = {
  directory: null,
  file: "A file workshop owns outright.",
  seed: "Created once, then never overwritten (the private config).",
  block: "One marked block inside a file the user owns.",
  "json-fill": "Adds unset JSON keys only.",
  "toml-fill": "Adds unset TOML keys only.",
  remove:
    "Deletes a file workshop installed and no longer ships (a retired repo profile).",
  command: "A profile command hook; planned only while its unless check fails.",
  tools:
    "Runs mise install for the tool list; the last apply step, and it fails if a tool is still missing.",
};

export const selectorKindText: Readonly<
  Record<SelectorKindName, string | null>
> = {
  always: null,
  platform: null,
  distro: null,
  omarchy: null,
  has: null,
  service:
    "A system service is installed or running. Probes the machine, so only profiles that contribute commands (no config, no hooks) may use it.",
  container:
    "A Docker or Podman container with this name, or running this image, is up. Asks the runtime, so only profiles that contribute commands (no config, no hooks) may use it.",
  exists: "A file or folder exists (~ is your home).",
  env: null,
  hostname: null,
  machine: null,
  all: null,
  any: null,
  not: null,
};

export const hookKindText: Readonly<Record<HookKindName, string | null>> = {
  file: "A file the profile owns outright.",
  block: "One marked block per profile inside a file the user owns.",
  command:
    "Runs before or after apply only while its required unless check fails.",
};

export const shellText: Readonly<Record<Shell, string | null>> = {
  bash: null,
  zsh: null,
  fish: null,
  pwsh: null,
};

export const packageManagerText: Readonly<
  Record<PackageManager, string | null>
> = {
  apt: null,
  dnf: null,
  pacman: null,
  apk: null,
  zypper: null,
  brew: null,
  winget: null,
  omarchy: null,
};

/** Selector kinds that only a private profile.d may use (`machine` too, which has its own rules). */
export const privateOnlySelectors: readonly SelectorKindName[] = [
  "hostname",
  "machine",
];

export const binaryText: Readonly<Record<string, string | null>> = {
  mise: "Developer tool manager, always on. Installed under $XDG_DATA_HOME/workshop/bin only when no mise is on PATH.",
};

export const pathText: Readonly<Record<string, string | null>> = {
  config: "Private, mode 0600, never in Git.",
  profiles:
    "Private profile.d: may use hostname and machine selectors and secrets.",
  repoProfiles: "Installed copy of src/profile.d.",
  state:
    "Typed runtime state: which version already ran doctor, and the last update check.",
  posh: null,
  mise: null,
  types: null,
  script: null,
  theme: null,
  receipt: null,
  downloads: null,
  bin: null,
};
