<!-- Generated from model/docs/spec.ts by tools/gen.ts. Do not edit by hand: change the model and run `bun run gen`. -->

# Feature Specification: Workshop

**Spec ID:** 001-workshop
**Status:** Draft; carried over from the CLI workshop that began in shah/shah, restarted here at v0.1.0
**Created:** 2026-11-27
**Decision authority:** Shahid N. Shah
**Input:** "A repository for my 'shell and creature comforts for all work
that I do at the CLI'." Built as a minimal, distro-independent setup
that keeps algebraically strongly typed TypeScript, Bun 1.4+, and minimal
shell pollution through a `shell` emit step. Every bootstrap and `workshop`
command must be safe to re-run.

## Why this document exists

This repository packages how Shahid works at a command line so any
machine he uses can be brought to the same state. This spec makes that
checkable: what the Workshop must and must not do, and how to tell. It is
generated from the typed model in `model/docs/spec.ts`; the
machine-readable model, [`ontology/workshop.ttl`](../../ontology/workshop.ttl),
is generated from the code, so the two cannot drift.

This is not an implementation plan.

## Clarifications

### Session 2026-11-27

- Q: Which npm libraries? → A: Keep `commander`, `chalk` and
  `@clack/prompts`, pinned.
- Q: Which platforms? → A: Any Linux distribution, WSL and macOS, and
  Windows 11+ as far as possible, with a companion `bootstrap.ps1`.
- Q: Which shells? → A: Independent of any one shell; `workshop shell`
  emits for bash, zsh, fish and PowerShell (`pwsh`).
- Q: Prompt? → A: Oh My Posh with the bundled `workshop.omp.json` theme.
- Q: System packages? → A: Detect and advise only; never install.
- Q: Private config? → A: Typed, under strict `$XDG` paths, never in the
  repository.
- Q: Secrets? → A: (2026-11-28) One age-encrypted SOPS file that mise loads and redacts; no command scope.
- Q: Git checkout registry? → A: Keep it. The root is `$WORKSPACES_HOME`,
  defaulting to `~/workspaces`, or `~/Work` on Omarchy.
- Q: Claude Code and Codex user defaults? → A: Keep.
- Q: Updates? → A: Add `workshop update`.
- Q: Ontology? → A: This repository gets its own ontology; the Workshop
  has nothing to do with any other repository's ontology.
- Q: Re-runs? → A: Everything is idempotent; bootstraps and every
  `workshop` command are safe to re-run.

### Session 2026-11-27 (profile.d)

- Q: Where do per-environment setups live? → A: In this repository's
  `src/profile.d/*.ts` ("for Omarchy do this", "for Fedora do that"),
  and per machine in the private `$XDG_CONFIG_HOME/workshop/profile.d/`. Both
  are picked up automatically and merged in a type-safe way.
- Q: What does each profile file export? → A: A typed `selector` as its core
  export.
- Q: Command hooks? → A: Allowed, with environment variables passed through
  from parent to child.
- Q: How is a machine identified? → A: Environment selectors first
  (platform, distro, has a command); a hashed machine fingerprint only when
  one machine truly needs it; hostnames allowed.
- Q: Hostname selectors in a public repository? → A: Only in the private
  profile.d (proposed by Claude, not objected to).

### Session 2026-11-27 (first acceptance run on Debian 13)

- Q: The prompt didn't change after install. → A: workshop installs Oh My
  Posh (latest) into the user's account through mise when none is on PATH.
- Q: shah/workshop should be in `~/workspaces`. → A: It is a built-in registry
  entry, and the bootstraps clone it there.
- Q: Doctor and updates? → A: Run `workshop doctor` the first time workshop runs
  in an interactive shell, and `workshop update --check` at least once an
  hour, with typed state.
- Q: Install advice? → A: Distribution-specific, not generic.

### Session 2026-11-27 (developer tools and SSH)

- Q: Which tool manager? → A: mise, always on (it is the core; the tool
  list is configurable, there is no switch to turn mise off).
- Q: Install the tools? → A: Yes: gh, ripgrep, fd, bat, fzf, eza, zoxide and
  atuin (jq, yq, delta and direnv were dropped 2026-11-28; mise covers them per project). `bwrap` and `socat` stay distribution-package advice.
- Q: GitHub? → A: Suggest `gh`, and after first login explain how to sign in
  before GitHub quietly stops working.
- Q: SSH helpers? → A: `workshop ssh` shows keys, shows how to copy a key from
  Linux, macOS or Windows (only the client's OS when it can be told), and
  covers common cases. A password login gets a colored hint using the same
  text as `workshop ssh copy`.

### Session 2026-11-27 (Nerd Fonts)

- Q: Prompt icons show as boxes in Windows Terminal; can `doctor` tell? →
  A: A terminal can't report its fonts, so `doctor` shows the owner's answer
  first, then what an SSH client sends, then local evidence (Windows registry
  and Windows Terminal settings, `fc-list`, font folders), else `unknown`.
- Q: How does the owner answer? → A: `workshop ux fonts installed` (and
  `missing`, `reset`), kept in the typed `state.json`.

### Session 2026-11-27 (eza and directory profiles)

- Q: `exa`? → A: `eza`, its maintained fork, is a default tool; `exa` is an
  alias for it. `tree`, `ls`, `ll` and `la` use it with colors and icons.
  Icons follow `workshop ux fonts` (dropped when fonts are `missing`).
- Q: Per-directory aliases and overrides? → A: `.workshop.profile.ts` files,
  applied while the shell is in that directory, only after `workshop profile
  allow` (the owner suggested `safe`, kept as an alias).

## Primary scenario

Shahid sits down at a new or rebuilt machine (any Linux, WSL, a Mac, or a
Windows 11 PC). He runs one bootstrap line. It gets Bun, pins one commit
of this repository, and brings his user account to the Workshop's desired
state: the CLI, his prompt, aliases and helpers in every shell he has, his
agent defaults, and his workspaces root. He restores his private config
from his own backup, runs `workshop git clone --all` to get his checkouts
back, and runs the bootstrap again later without fear, because a second
run changes nothing.

### Acceptance scenarios

1. **Given** a fresh user account, **when** the bootstrap runs, **then**
   `workshop` is installed and `workshop plan` reports no changes.
2. **Given** an installed Workshop, **when** the bootstrap or
   `workshop apply` runs again, **then** it reports "No changes needed." and
   no file changes.
3. **Given** a startup file with the user's own content, **when** `apply`
   runs any number of times, **then** that content is unchanged and the
   file holds exactly one workshop block.
4. **Given** the workshop block is deleted from a startup file, **when** a
   new shell starts, **then** nothing from the Workshop loads in it.
5. **Given** a registered repository, **when** `workshop git clone --all`
   and `workshop git update --all` run twice, **then** the second runs
   report it present and up to date.
6. **Given** `workshop update` and the installed commit is current,
   **when** it runs, **then** it reports up to date and changes nothing.
7. **Given** this repository, **when** `bun run check` runs, **then** it
   passes only if every generated file is current and the ontology parses.
8. **Given** a fresh Debian 13 account with no `oh-my-posh`, **when** the
   bootstrap runs and a new shell opens, **then** the workshop prompt shows,
   shah/workshop is at `~/workspaces/github.com/shah/workshop`, and that first
   shell prints `workshop doctor` once.
9. **Given** profiles in both profile.d directories, **when**
   `workshop plan --explain` runs, **then** it lists which profiles match
   this machine and which layer set each overridden value.

### Edge cases

- A startup file is a symlink (a dotfiles manager): the block is written
  to the link's target and the link stays.
- The user already has an alias or function with a Workshop name: theirs
  wins.
- A checkout has local changes or has diverged: `git update` skips it and
  says so.
- The private config has the wrong mode or owner: every command that reads
  it refuses until it is fixed.
- bash, zsh, fish and PowerShell 7 are exercised by the self-test, and
  `bootstrap.ps1` runs twice under PowerShell 7 on Linux. Native Windows
  behavior has not yet been exercised. [NEEDS CLARIFICATION: first run on
  a Windows 11 PC.]

## Requirements

### Scope and safety

- **FR-001**: The Workshop MUST hold only generic defaults. It MUST NOT
  contain secrets, tokens, personal email addresses, hostnames, IP
  addresses or details of any specific network or machine.
- **FR-002**: Personal settings (aliases, paths, repositories, secrets)
  MUST live only in the private config, which MUST be a regular file the
  user owns with mode 0600, and which the Workshop MUST NOT overwrite once
  created.
- **FR-003**: The Workshop MUST NOT install system packages or require
  `sudo` or administrator rights. `workshop doctor` MUST report missing tools
  with the install command for the detected package manager.

### Idempotence

- **FR-004**: `workshop plan` MUST be read-only.
- **FR-005**: A second `workshop apply`, bootstrap, `git` or
  `config set-secret` with the same input MUST change nothing and say so.
- **FR-006**: Files the user owns (startup files, agent settings) MUST be
  changed only inside one marked block or by adding keys that are unset.

### Platforms and paths

- **FR-007**: The Workshop MUST run on Linux (any distribution), WSL,
  macOS and Windows 11+, with Bun 1.4 or newer.
- **FR-008**: The bootstraps MUST install only mise from a pinned release whose
  SHA-256 they verify, into the user's account, and MUST get the latest Bun
  from that mise when no Bun 1.4 or newer is on PATH. A mise already on PATH MUST
  be used instead of a second copy, and `apply` MUST refuse one older than the
  pinned release, saying how to update it.
- **FR-009**: Paths MUST follow the XDG Base Directory spec on every OS,
  including macOS and Windows, ignoring relative `XDG_*` values.

### Shell emit

- **FR-010**: A startup file MUST receive at most one marked block, which
  evaluates `workshop shell <shell>`; everything else MUST come from that
  output at shell start.
- **FR-011**: `workshop shell` MUST support bash, zsh, fish and pwsh, MUST
  NOT override an existing alias or function of the same name, and MUST
  NOT output secret values.
- **FR-012**: The prompt MUST be Oh My Posh with the bundled theme by
  default, loaded only when `oh-my-posh` is installed.

### Secrets, checkouts, agents, updates

- **FR-013**: `workshop config set-secret` MUST store the value age-encrypted in a
  SOPS file that mise loads with `redact = true`. Secret values MUST NOT appear
  in command lines, diagnostics, shell init code or `config check` output.
- **FR-014**: Registered checkouts MUST default to
  `$WORKSPACES_HOME/<host>/<owner>/<repo>`; `$WORKSPACES_HOME` MUST default
  to `~/workspaces`, or `~/Work` on Omarchy.
- **FR-015**: Claude Code and Codex user-level defaults MAY be filled when
  those tools are present, and MUST NOT override any value the user set.
  Claude Code's `settings.json` and Codex's `config.toml` MUST be written only when they do not exist, and
  never with a sandbox block where Claude Code has no sandbox (native Windows;
  Linux and WSL without bubblewrap and socat); an existing file MUST be left
  byte-identical, with `doctor` and `apply` printing the keys they would suggest
  and `doctor` flagging a strict sandbox on a platform without one.
- **FR-016**: The install source MUST be a git checkout of this repository
  (default `$WORKSPACES_HOME/github.com/shah/workshop`), and `git` MUST be
  required with no fallback: the bootstraps stop with the install command
  when it is missing. `workshop update` MUST fetch that checkout, preview the
  candidate's plan from a temporary worktree, fast-forward only, and apply
  from the checkout. It MUST refuse, changing nothing, when the checkout is
  dirty, detached or diverged. The installed CLI is a copy written by
  `apply`, with a receipt naming the checkout and its commit. There is no
  migration or compatibility code for earlier install methods.
- **FR-042**: `workshop uninstall` MUST list what it would remove and change
  nothing without `--yes`; with `--yes` it MUST remove only what workshop
  created or marked (startup and guidance blocks, launcher, installed copy,
  state, cache, mise tool list), keep the owner's other lines, keep the
  private config unless `--purge`, never delete the git checkout, and be a
  no-op when run again.
- **FR-043**: When an AI agent is driving the shell (a variable in
  `agentVariables`, or `WORKSHOP_AGENT=1`; `WORKSHOP_AGENT=0` turns it off),
  `workshop shell` MUST leave out the eza aliases and the prompt theme, MUST
  default `GIT_PAGER`, `PAGER` and `GIT_TERMINAL_PROMPT` to plain values, and
  the greeting MUST stay silent.
- **FR-044**: `workshop profile allow` MUST refuse when an agent is detected,
  even with `--yes` or `WORKSHOP_AGENT=0`. This is a guardrail against
  accidents, not a sandbox.
- **FR-045**: `workshop context [--json]` MUST report in one call the workshop
  version and commit, whether an agent is detected, platform, distribution,
  shell, working directory, workspaces root, git state, tool versions,
  problems, matching profiles and the
  sandbox prerequisites.
- **FR-046**: Every command MUST be classified in `commandEffects` as
  `query`, `change`, `advice`, `emit` or `run`; every `query` MUST take
  `--json`; `workshop commands [--json]` MUST list them. Exit codes: 0 success,
  1 failure, 2 usage error.
- **FR-047**: `workshop vscode` (a core command) MUST preview by default, fill only unset keys
  of VS Code's user settings, never rewrite a file with comments, and only
  advise about extensions.
- **FR-048**: `workshop wt new|ls|prune` MUST keep worktrees at
  `<repo>.wt/<branch>`, be idempotent, and prune only clean worktrees under
  that directory whose remote branch is gone (or merged, with `--merged`),
  previewing unless `--yes`.
- **FR-049**: CI MUST run the format check, the self-test and the ontology
  check on Linux, macOS and Windows, and the self-test MUST use the real mise,
  never a stand-in.
- **FR-050**: A repository or private profile MAY export `commands`: a
  command group (a root command name that is not a core command, a summary,
  the effect of every leaf command, and `activatesWhen` and optional `advice`
  in plain words) with a `load` function that imports its code from
  `src/ext/`. The group MUST exist for `workshop <group>` only through its
  profile; a private profile MUST NOT export it unless it is a command profile. Two
  profiles providing one group, or a group named like a core command, MUST
  be refused.
- **FR-051**: The `service` selector (`{ kind: "service", name, state? }`)
  MUST match when the service is installed (a command on PATH, or a unit the
  service manager knows) or, with `state: "running"`, running. It probes the
  machine, so a profile using it MUST NOT also set `config` or `hooks`, and a
  commands-only profile MUST NOT be probed at shell start.
- **FR-052**: Core commands MUST NOT import a profile's command module. A
  group's code MUST load only when that group, `help` or `commands` runs. An
  inactive group MUST still be listed, exit 2 when run, and say when it turns
  on and what to do. `commands --json` MUST show each command's `source`,
  `active` and `activatesWhen`, and a group's leaf commands and every query's
  `--json` MUST match what it declared.
- **FR-053**: `workshop apply` MUST install `src/ext/*.ts` beside the
  installed profile.d and remove retired ones.
- **FR-061**: `workshop signin [--json]` MUST report, for GitHub, Codex,
  Claude and ssh-agent, whether the tool is installed, whether you are signed
  in (or `null` when it can't tell), and the command to sign in; it MUST
  never print or accept a token, password or code.
- **FR-062**: `workshop agent status [--json]` MUST list the installed agent CLIs;
  `workshop agent start <claude|codex> <branch>` MUST create or find the
  branch's worktree and start the agent in it, and MUST refuse when an agent
  is already driving the shell.
- **FR-063**: `workshop config edit` in VS Code MUST open the private config
  through a generated workspace (mode 600, in the cache folder) with
  auto-save, hot exit and local history off.
- **FR-066**: A profile MAY export `recommends` (`{ tool, why }` entries).
  Only `workshop doctor` MUST show them, as a warning when the tool is missing;
  workshop MUST NOT install anything because of them.
- **FR-067**: The `exists` selector (`{ kind: "exists", path }`) MUST match
  when the file or folder exists, with `~` meaning the home folder. A block
  hook MAY set `within: "object"` to put its block just inside a JSON or JSONC
  object's opening brace, creating `{}` when the file is new.
- **FR-068**: The `omarchy-workstation` profile MUST apply only on Omarchy with
  `~/.config/hypr/hyprland.lua`, MUST add its Hyprland binding, Omarchy menu
  entries and web apps only through managed blocks, files of its own and
  idempotent `omarchy webapp install` hooks, and MUST NOT hold work accounts,
  tenants or private URLs. The default browser stays a private choice.
- **FR-069**: `zoxide` MUST be a default tool. Where it is installed, the
  shell init MUST load `zoxide init <shell>` (bash, zsh, fish, pwsh) giving `z`
  and `zi`, plus a `cdz` alias for `z` that never replaces one you set, and
  MUST NOT replace `cd`. An agent's shell MUST NOT get it. `workshop apply` MUST
  teach zoxide the existing registered checkouts once, so a second apply
  changes nothing.
- **FR-070**: `atuin` MUST be a default tool. Where it is installed, the shell
  init MUST load `atuin init <shell> --disable-up-arrow` (bash, zsh, fish and,
  when the installed Atuin supports it, pwsh) so Ctrl-R is Atuin's and the up
  arrow keeps its stock behavior, once per shell. `workshop apply` MUST fill
  only the unset Atuin keys `auto_sync = false`, `update_check = false`,
  `style = "compact"` and `secrets_filter = true`, never change a key you set,
  and MUST NOT run `atuin login` or `atuin register`.
- **FR-071**: Where `fzf` is installed, the bash, zsh and fish shell init MUST
  load `fzf --bash|--zsh|--fish` before Atuin (so Ctrl-R stays Atuin's), and
  MUST set `FZF_DEFAULT_COMMAND`, `FZF_CTRL_T_COMMAND` and `FZF_ALT_C_COMMAND`
  to `fd`, and the Alt-C and Ctrl-T previews to `eza` and `bat`, only where
  unset and only when those tools exist.
- **FR-072**: The zsh shell init MUST source zsh-fzf-tab, zsh-autosuggestions
  and zsh-syntax-highlighting, in that order, only when installed in a usual
  place. The bash init MUST source ble.sh only when `WORKSHOP_BLE=1`. The pwsh
  init MUST set PSReadLine list-view predictions from history, guarded by
  PSReadLine 2.2 or later. `workshop doctor` MUST report missing zsh plugins.
  No agent's shell gets any of FR-070 to FR-072.
- **FR-073**: Every shipped `src/profile.d/*.ts` MUST export `about`
  (`title`, `summary`, `use`) and have a guide in `model/guides/<name>.ts` whose type requires the
  sections What it is, When it applies, How it works, Install, Use it, Turn it
  off and Troubleshooting, rendered to `docs/profiles/<name>.md`. A shipped
  profile without `about` MUST fail to load, and the type checker MUST fail
  on a missing guide or section. A profile
  MAY export `install`: package names per supported package manager (and a
  note), which is shown and never run.
- **FR-074**: `workshop profile catalog` (a query) MUST list every repo and
  private profile.d profile with its title, summary and whether it applies to
  this machine, and for one that does not, the condition in plain words.
  `catalog <name>` MUST add what it contributes, how to use it, the package
  command for this machine's package manager when the profile has `install`
  and is not active, and a link to its guide on GitHub at the installed
  revision. `--docs` MUST print the guide from this machine, `--active`
  filters, `--json` is complete. An unknown name MUST exit 1.
- **FR-075**: fzf's `FZF_DEFAULT_COMMAND`, `FZF_CTRL_T_COMMAND` and
  `FZF_ALT_C_COMMAND` MUST use `fd`, and the previews `bat`, only when the name resolves to a
  real program (mise installs both) (fzf runs them without shell aliases).
- **FR-086**: File convergence MUST live in `src/lib/steps.ts`: one file with
  no dependency on workshop, holding the closed union of file steps
  (`directory`, `file`, `seed`, `block`, `json-fill`, `toml-fill`, `remove`), planners that return only the steps that differ from disk, atomic
  writes that follow symlinks, and marked-block
  editing that refuses damaged markers. `workshop apply` MUST install
  `src/lib/` beside the CLI, and MUST NOT install test files.
- **FR-087**: Detecting the machine and advising installs MUST live in
  `src/lib/advisor.ts`: pure functions with no dependency on workshop that map
  the platform and `/etc/os-release` to a package manager, build the
  paste-ready install command (`sudo`, or `su -c` where there is none), say
  what to do for a tool the manager has no package for, and compare versions
  numerically. The advisor MUST NOT install anything or run `sudo`.
- **FR-088**: The document engine MUST live in `packages/docgen` with no
  dependency on the rest of the repository: the `Doc` algebra and Markdown
  renderer (`doc.ts`), a writer and checker for generated files that removes
  stale ones in folders it owns (`sync.ts`), and typed triples rendered as
  Turtle over a closed vocabulary with a dangling-reference check
  (`turtle.ts`). It MUST follow the model and tools typing rules (no `any`, no
  casts). `tools/gen.ts` and `tools/ontology.ts` MUST use it and only say
  what the Workshop generates.
- **FR-089**: Git worktree handling MUST live in `src/lib/worktrees.ts` with no
  dependency on workshop: locate the repository from any of its worktrees,
  list worktrees with uncommitted changes and whether their remote branch is
  gone or they are merged, create a branch's worktree idempotently under
  `<repo>.wt/`, and select for pruning only clean worktrees under
  `<repo>.wt/` whose work is on the remote. Its tests MUST use real git
  repositories.
- **FR-090**: proxier MUST be able to emit its services for more than Traefik,
  chosen by the `target` setting: Traefik (default), Caddy JSON, nginx
  upstream and server blocks, or a Cloudflare Tunnel `ingress` list, each
  built only from values the decoders validated. `write` MUST write a file
  named for the target. `proxier schema <traefik|health|index>` MUST print a
  JSON Schema built from the same patterns the decoders use.
- **FR-091**: `workshop mcp` MUST serve a Model Context Protocol server over
  stdio (`src/lib/mcp.ts`, no dependency on workshop) whose tools are exactly
  the active commands whose effect is `query`, that take `--json`, and that
  have no required argument. Every tool MUST take no arguments, so a client
  cannot choose what runs, MUST run `workshop <command> --json`, and MUST be
  announced read-only. A command that changes anything MUST NOT be a tool.
- **FR-092**: `workshop pins` MUST list every pinned version (mise and the
  npm dependencies; Bun and Oh My Posh follow latest and have no pin) and, with `--online`, look up the
  newest release of each anonymously (no credential is sent) and say which are
  behind. It MUST NOT edit a pin: bumping needs the new release's checksums,
  which the owner reviews. A lookup that fails MUST be reported per pin, not
  fail the command. `src/lib/pins.ts` MUST take its network function as a
  parameter.
- **FR-093**: `workshop apply` MUST keep a thin `AGENTS.md` in the home
  folder by default: pointers (`workshop context --json`, `commands --json`,
  `mcp`, `signin`, `wt new`, `profile catalog`, where the settings and
  repositories are, where the documentation is), not documentation. The
  `agentsFile` setting MUST control it: `write` (default true), `path`
  (default `~/AGENTS.md`; a relative path is under the home folder) and
  `existing` (`leave`, the default, or `append`). The file MUST be written
  only when it does not exist, when it already holds workshop's marked block
  (only the block changes; text outside it is kept), or when `existing` is
  `append` (only the block is added). A file with damaged markers MUST be left
  alone. `workshop agent status` MUST report the file's state, and
  `uninstall` MUST remove the block.
- **FR-094**: The pure parts of the SSH help (reading a public key and its
  fingerprint, how a session logged in, the client's OS, copy commands per
  client OS, `~/.ssh/config` host blocks and a read-only `sshd_config`
  reader) MUST live in `src/lib/ssh.ts`, which imports nothing from workshop,
  reads no file and runs no program, and is tested with plain strings. The
  commands that touch the disk or the network stay in the CLI.
- **FR-095**: proxier's output MUST be exercised against the real programs it
  feeds, in a CI workflow of its own that is not part of the per-push gate:
  Traefik through its HTTP provider (discovery, policy, polling) and its file
  provider, Caddy (configuration accepted, request routed) and nginx
  (`nginx -t`, request routed). Each check MUST also show that a host outside
  the policy is not routed. Downloaded programs MUST be verified against the
  checksums published with their release.
- **FR-078**: `workshop apply` MUST install `shop` as a second launcher
  (`shop.cmd` too on Windows) that behaves exactly like `workshop`, and
  `uninstall` MUST remove both. Documentation MUST name the command
  `workshop`; `shop` is mentioned only as the short alias.
- **FR-079**: Every Markdown document (README.md, AGENTS.md, this
  specification, the profile guides), the documentation site (built from the
  same typed model by `tools/site`) and `ontology/workshop.ttl` MUST be
  generated from the typed model by `bun run gen`, each starting with a
  statement that it is generated. `bun run check` MUST fail when a generated
  file is out of date or no longer produced, and a local git hook MUST
  regenerate them on commit.
- **FR-080**: The model and the tools MUST be strict TypeScript: no `any`,
  no `as` casts, closed tagged unions with exhaustive handling, branded
  or literal-union identifiers, and external data read only through typed
  decoders. The whole program MUST pass `tsc` with `strict`,
  `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and the
  unused-code checks, on TypeScript 7 or later, with
  `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noImplicitReturns`,
  `noPropertyAccessFromIndexSignature` and
  `isolatedModules` (no enums, namespaces or parameter properties). The number of `as` casts in `src/` MUST NOT grow.
- **FR-082**: The `container` selector (`{ kind: "container", name }`) MUST
  match when a Docker or Podman container with that name, or running an image
  with that base name, is up. It asks the runtime, so a profile using it MUST
  NOT also set `config` or `hooks`. A faked machine (`WORKSHOP_FACTS`) has no
  containers.
- **FR-083**: `bin/proxier.ts` MUST be one file with no dependency on
  workshop or on any package, usable on its own with Bun. Services publish
  `<prefix>/index.json`, `<prefix>/traefik.ts.json` and
  `<prefix>/health.ts.json` (and the `.ts` sources); the prefix, document
  names, suffix, listen address, provider path, timeouts, size limit, domains,
  entry points, certificate resolver, backend host, approved middlewares,
  ignored ports, allowed users, token variable and declared services MUST all
  be settings (flag, environment variable or file).
- **FR-084**: proxier MUST NOT execute anything it fetches. It MUST send one
  GET per candidate without following redirects, within a timeout and a size
  limit, accept only a JSON content type, and decode every field with a strict
  pattern so no value can add Traefik rule syntax. A service document MUST NOT
  be able to change the backend address, disable TLS verification, name a
  middleware or entry point the owner did not approve, or claim a host outside
  `domains`.
- **FR-085**: When two services claim the same name or the same host and path,
  proxier MUST serve neither and report both. `serve` MUST keep the last good
  configuration when a sweep fails, listen on loopback unless a bearer token
  is configured, compare the token in constant time, and refuse to start
  otherwise. `write` MUST replace its file atomically and only when the
  content changed. proxier MUST NOT change a firewall or Traefik's static
  configuration.

### Profiles (profile.d)

- **FR-018**: workshop MUST load every `*.ts` file in `src/profile.d/`
  and `$XDG_CONFIG_HOME/workshop/profile.d/`, in name order. Each MUST export
  a typed `selector` and MAY export `config` and `hooks`; any other export
  MUST be refused. A private profile MUST be a regular file the user owns
  that is not group- or world-writable.
- **FR-019**: Layers MUST merge in this order, later winning: built-in
  defaults, matching repository profiles, `workshop.conf.ts`, matching
  private profiles. Secrets MUST NOT be a config setting.
- **FR-020**: `hostname` and `machine` selectors MUST be refused in repository
  profiles.
- **FR-021**: A `command` hook MUST declare `unless`; it MUST run only while
  `unless` fails, and apply MUST fail if `unless` still fails after it runs.
  Its child gets a minimal environment plus the variables it lists.
- **FR-022**: `workshop whoami` MUST print the facts selectors match;
  `plan --explain` MUST show matches and overrides; `plan --as` MUST plan
  for given facts without reading this machine.

### First run on a machine

- **FR-023**: Oh My Posh MUST be in the mise tool list at `latest`, so
  `apply` installs it through mise without `sudo`, unless the config sets
  `tools: { "oh-my-posh": false }`.
- **FR-024**: This repository MUST be a built-in registry entry, and the
  bootstraps MUST clone it to `$WORKSPACES_HOME/github.com/shah/workshop` when
  `git` is present.
- **FR-025**: The first interactive shell after each install or upgrade MUST
  run `workshop doctor`, and interactive shells MUST start a background
  `workshop update --check` when the last check is over an hour old. Both MUST
  write only to stderr, MUST NOT fail a shell, and MUST record their state in
  the typed `$XDG_STATE_HOME/workshop/state.json`.
- **FR-026**: Install advice (doctor, the end of `apply`, the bootstraps)
  MUST name the distribution and give its exact command, using `su -c` when
  there is no `sudo`.

### Developer tools, GitHub and SSH

- **FR-027**: The bootstraps MUST make mise available (the pinned, SHA-256 checked release in
  `$XDG_DATA_HOME/workshop/bin/` when none is on PATH, no `sudo`), and `apply` MUST write the
  tool list to `$XDG_CONFIG_HOME/mise/conf.d/workshop.toml`, run `mise install`
  last, and fail if a listed tool is still missing. A user's own mise
  `config.toml` wins. `tools: { name: false }` leaves a tool out.
- **FR-028**: The default tools MUST be gh, ripgrep, fd, bat, fzf, eza, zoxide
  and atuin; `workshop shell` MUST activate mise for each supported shell.
- **FR-096**: `workshop doctor` MUST relay `mise doctor --json` as one "mise setup"
  row (a warning when mise reports a problem or is not activated, never a failure),
  show each tool once, and end with a short tour of mise commands in text mode only.
- **FR-097**: The repository MUST have a `mise.toml` that installs Bun and defines
  the tasks `gen`, `check`, `unit`, `test`, `fmt` and `all`, and the manual MUST say
  which mise features workshop uses and which it does not, with the reason
  (section "Where mise stops and workshop starts").
- **FR-098**: `workshop update` MUST clear Oh My Posh's cache every time it runs,
  whether or not anything new was applied, and say so. It MUST NOT touch mise's caches.
- **FR-099**: `workshop git adopt` MUST find Git checkouts under the workspaces root that
  the registry does not know, ask about each one at a time, and register the ones
  the owner accepts (by origin, with a path only when it is not the default
  location). Without a terminal it MUST refuse unless `--yes` is given.
- **FR-100**: `workshop git browse` MUST list the repositories reachable through `gh`
  and `glab` (never handling their tokens), hide archived, forked, registered and
  already-present ones unless asked, let the owner pick with a type-to-filter list,
  and register the picks without cloning until the owner agrees. `--yes` MUST need
  `--owner`, and `--json` MUST register nothing.
- **FR-101**: The README MUST stay short (what it is, install, links) and point to a
  documentation site published on GitHub Pages. The site MUST be built by
  `tools/site` from the typed model (no hand-written pages), highlight code at
  build time, draw diagrams from text, work in light and dark, and `bun run
  check` MUST fail when an internal link or section anchor does not resolve.
- **FR-102**: On Linux, `apply` MUST install osquery by default through mise's GitHub
  backend; on macOS and Windows, where that backend cannot unpack the release, `doctor`
  MUST advise the system installer instead. `workshop osq` MUST run a query through
  `osqueryi`, color the answer with `bat` and pick a table with `fzf` only at a terminal, and
  print plain JSON otherwise.
- **FR-105**: On Windows, `workshop git clone` MUST refuse a workspaces root inside OneDrive,
  refuse a checkout whose path has a name Windows cannot hold (a reserved device name, a
  trailing dot or space, a forbidden character, over 255 characters per segment or 259 in
  all), and set `core.longpaths` in each clone. `workshop doctor` MUST warn about a
  root inside OneDrive and about Windows long paths being off. The pure checks MUST live
  in `src/lib/winpaths.ts`.
- **FR-106**: In an interactive PowerShell, `workshop shell pwsh` MUST also set console output to
  UTF-8 without a BOM, bind the PSReadLine editing keys (Ctrl+d exits on an empty line,
  Tab shows a menu, Up and Down search history, the usual Ctrl and Alt line-editing keys),
  and define small helpers (`..`, `up`, `touch`, `open`, `path`, `ports`,
  `killall`, `export`, `unset`, `wcd` to jump to a checkout under the workspaces root, and the short git names) only where nothing by that name
  exists. None of it MUST run when an agent drives the shell.
- **FR-107**: The shipped Oh My Posh theme MUST draw the git segment purple (#B38CFF) when the
  current folder is inside the workspaces root and the repository is clean and in sync;
  any other state keeps its usual colour.
- **FR-108**: On Windows, `workshop doctor` MUST warn when PowerShell's execution policy is
  Restricted or AllSigned and print the `Set-ExecutionPolicy` command for the current
  user. workshop MUST NOT change the policy itself.
- **FR-109**: workshop MUST keep a local usage record per command run (on by default; `workshop
  telemetry off` or WORKSHOP_TELEMETRY=0 turns it off): the command name from a fixed list, exit
  code, duration, version, OS, architecture, shell kind and whether an agent drove it. It MUST
  NOT record arguments, paths, host, repository or user names, MUST NOT send anything over the
  network, and MUST NOT make a command fail or slow down when recording fails. Records live in a
  SQLite file and an OTLP/JSON-lines file under the state folder, and osquery reads the SQLite
  file as the table `workshop_usage` through `workshop osq`. The pure parts MUST live in
  `src/lib/telemetry.ts`.
- **FR-110**: Typing `workshop` alone in a terminal MUST offer a plain-words menu of common tasks
  (check my setup, apply, update, add a repository, see what I ran lately, show every command),
  run the choice, and print the real command afterwards. It MUST NOT appear when an agent drives
  the shell or when input or output is not a terminal.
- **FR-111**: On Windows, `workshop apply` MUST write one Windows Terminal fragment holding
  command-palette actions (Ctrl+Shift+P) that type workshop's common commands, idempotently,
  and MUST NOT edit `settings.json`. The pure parts MUST live in `src/lib/termfrag.ts`.
- **FR-112**: `workshop fix` MUST change only what a named fix covers, ask first (or take --yes),
  and on Windows use the system's own elevation prompt rather than asking the person to open an
  elevated shell. It MUST say "No changes needed" when nothing is wrong.
- **FR-113**: Before `workshop apply` changes or removes a file, it MUST save the old copy under the
  state folder (one folder per run, the newest ten kept), and `workshop undo` MUST put the
  newest run back, removing files that run created. A run that changed no file MUST leave no
  record. The pure parts MUST live in `src/lib/undo.ts`.
- **FR-114**: `workshop doctor --html` MUST write one self-contained page (no network, no external
  files, text escaped) with the same findings, a Copy button on each command, and light and dark
  colors; `--open` opens it with the system's default program. The pure parts MUST live in
  `src/lib/report.ts`.
- **FR-115**: In interactive sessions only, PowerShell MUST print a one-line hint when a Unix command is
  mistyped and absent, and bash and zsh MUST print one when a Windows command is. A hint MUST never run
  anything, and MUST chain to any handler already installed.
- **FR-116**: `sops` and `age` MUST be optional tools that mise installs, and `workshop doctor`
  MUST warn when a secrets file exists without its age key (`SOPS_AGE_KEY_FILE`, else mise's default path).
- **FR-117**: `workshop git add PATH`, where PATH is the top of an existing checkout, MUST register it
  where it is and MUST NOT clone a copy.
- **FR-118**: A repository registry name MUST be allowed to start with a dot (the `.github` repository),
  and MUST NOT be `.` or `..`.
- **FR-119**: The Windows `.cmd` launcher MUST run its final commands as `(goto) 2>nul & <command>` (never followed by `exit /b`, which would return 0), because
  cmd reads a batch file while it runs and `apply` rewrites the launcher during `update`.
- **FR-120**: `workshop ssh discover` MUST also read hosts from `~/.ssh/config` (the profile runs `ssh <alias>`;
  an address found another way wins), try this network's gateways and DHCP servers (kept only if they answer
  SSH), and browse `_ssh._tcp` over multicast DNS. Each profile MUST carry a `comment` with its summary,
  address and port, source and banner. On any UniFi failure it MUST write a trace under
  `$XDG_STATE_HOME/workshop/logs/` and print its path; the key appears there only as its length and an
  8-hex SHA-256 prefix, and a 401 everywhere while the console page answers MUST be reported as a cloud key.
- **FR-121**: workshop MUST NOT run Windows PowerShell 5.1 (`powershell.exe`): no command starts it, the pwsh init code
  refuses to load in it and says to install PowerShell 7, and the bootstrap stops with the same advice. Once a day, from the
  background update check, workshop MUST compare the installed `pwsh` with the newest stable PowerShell release and the
  interactive shell greeting MUST print the upgrade command when a newer one exists. `workshop doctor` MUST warn, with the upgrade command, when PowerShell is older than 7.6 (LTS), on Windows when it is missing, and on Windows when Terminal's default profile is Windows PowerShell 5.1 (read from its settings, never by starting it). The background check MUST NOT
  open any visible window on Windows: it runs detached with a hidden console (a child that is not detached is killed when the shell's process exits) and every
  program it starts is hidden.
- **FR-104**: `workshop doctor` MUST warn, read-only, when the PowerShell profile it
  writes to is inside OneDrive (and `apply` MUST say so when it changes anything), and
  when the PowerShell profile that loads after it starts its own prompt (oh-my-posh or
  starship), naming the file and line. After `apply`, `doctor` MUST find the tools mise
  just installed even though this process's PATH predates them, and the `tools` step
  MUST run from the home folder, and try a failed `mise install` up to two more times.
- **FR-103**: `workshop ssh discover` MUST find SSH servers from the neighbour table,
  configured IPv4 blocks (each at most 1024 addresses) and, when configured, a UniFi
  console's local API (private IPv4 only, key from an environment variable, never
  from the config file), confirm each by its SSH banner, and name it by reverse DNS,
  then the UniFi name, then its address. It MUST preview by default; `--add` on Windows
  (or `--out`) writes one Windows Terminal fragment, idempotently, and never edits
  `settings.json`. Roles, colour schemes and icons come from the banner and the device
  type. The pure parts MUST live in `src/lib/termfrag.ts`. Personal values (subnets,
  console URL, account) MUST live only in the private config.
- **FR-029**: `workshop doctor` MUST report whether GitHub is signed in and, if
  not, give the exact next step (`gh auth login --web --git-protocol https`
  then `gh auth setup-git`); interactive shells MUST remind at most once a
  day until signed in.
- **FR-030**: `workshop ssh` MUST provide status (default), keys, new, copy,
  authorize (file, stdin or `--github <user>`), authorized, test, harden and
  host add|list|remove. Every change MUST be idempotent, and `harden` MUST
  only print advice.
- **FR-031**: `ssh copy` MUST show only the client's OS when known (from
  `LC_WORKSHOP_OS`, `WORKSHOP_CLIENT_OS` or iTerm2's `LC_TERMINAL`), otherwise
  Linux, macOS and Windows, using the address from `SSH_CONNECTION`.
- **FR-032**: A login that used a password (from `SSH_USER_AUTH`, else the
  sshd log for that client address and port, else no authorized keys) MUST
  show a short colored hint once per connection that names `workshop ssh copy`
  (the full per-OS steps stay behind that command, and each shows how to check
  for an existing key and creates one only when it is missing); `WORKSHOP_SSH_HINT=0` MUST silence it.

### Fonts

- **FR-033**: `workshop doctor` MUST show a Nerd Font row that is `unknown`
  until evidence or the owner's answer exists, and MUST NOT guess `installed`.
- **FR-034**: `workshop ux fonts [status|installed|missing|reset|install]` MUST
  keep the owner's answer in `state.json` idempotently; `install` MUST only
  show the command unless `--run` is given.
- **FR-035**: Over SSH the owner's client MUST be able to send its answer in
  `LC_WORKSHOP_FONTS`, which wins over anything the server can see.

### Reloading the current shell

- **FR-036**: After a successful `workshop update` or `workshop apply`, bash,
  zsh and fish MUST re-source workshop's init in the running shell through the
  `workshop` shell function (never for `--check`, `--json`, `--help`); where
  that can't be done (PowerShell, or a shell that hasn't loaded the function
  yet) the CLI MUST print the exact command for the user's shell and say that
  logging out and in also works.

### eza and directory profiles

- **FR-037**: `eza` MUST be a default tool. When it is on PATH, `ls`, `ll`,
  `la`, `tree` and `exa` MUST use it with colors, git status and
  directory grouping, with icons unless the owner said fonts are missing; an
  alias the owner set in `aliases` MUST NOT be replaced.
- **FR-038**: The config MUST accept plain `env` variables (never secrets).
- **FR-039**: Directory profiles MUST be mise's: a `mise.toml` in the current
  directory or a parent applies its env, PATH and tools while the shell is
  there, because `workshop shell` activates mise. workshop MUST NOT carry its
  own per-directory hook or file format.
- **FR-040**: A `mise.toml` MUST NOT be used until the owner trusts it:
  `workshop profile allow` shows the file under a 🚨 warning that its tasks and
  hooks will run with no limits, then runs `mise trust`; any edit makes it
  untrusted again (mise's rule). Shells started by an agent MUST set
  `MISE_SAFE=1`.
- **FR-041**: `workshop profile list|allow|deny|init` MUST be idempotent, and
  `profile init` MUST never overwrite. `profile list` (alias `ls`) MUST show
  the mise config files that apply here and whether mise trusts them.

### Model of record

- **FR-017**: `ontology/workshop.ttl` MUST state the Workshop's version,
  commands and their effects, platforms, shells, step kinds,
  selector and hook kinds, repository profiles, package managers, pinned
  dependencies and the pinned mise, XDG paths, update-check interval and
  minimum Bun version. It MUST be generated from the code (`tools/ontology.ts`), and
  `bun run check` MUST fail when the file on disk is stale.

## Key entities

- **Workshop** — `src/`: the CLI (`workshop.ts`), its self-test, the theme,
  and `install/`, the two bootstraps. Modeled as `ws:workshop`.
- **Profiles** — `src/profile.d/*.ts` (environment setups, public) and
  `$XDG_CONFIG_HOME/workshop/profile.d/*.ts` (this machine, private). Modeled
  as `ws:Profile`.
- **State** — `$XDG_STATE_HOME/workshop/state.json`: which version already
  ran doctor, and the last update check.
- **Private config** — `$XDG_CONFIG_HOME/workshop/workshop.conf.ts`, typed by
  the generated `workshop.auto.d.ts`. Never in any repository.
- **Model** — [`model/`](../../model/): the typed documents, guides and
  vocabulary text everything else is generated from.

## Success criteria

- **SC-001**: `bun --no-env-file src/workshop.ts test` passes, running
  every command twice in a temporary HOME.
- **SC-002**: `bun run check` passes: strict type check, generated files
  current, ontology parses, bootstraps agree.
- **SC-003**: A bootstrap from GitHub, run twice in a fresh account,
  reports "No changes needed." the second time.

## Out of scope

- Desktop integrations (menus, status bars, web-app launchers, cloud drive
  mounts): the Workshop is CLI-only.
- Anything about a particular network or fleet of machines: those belong
  in their own private repositories.

## Open questions

- [NEEDS CLARIFICATION: first run on a Windows 11 PC.]

## Review & acceptance checklist

- [x] Every requirement is testable (MUST / MUST NOT / MAY), not aspirational
- [x] No implementation detail beyond the behavior Shahid specified
- [x] Every requirement traces to Shahid's direct statements of 2026-11-27
- [x] Ambiguities are marked `[NEEDS CLARIFICATION]`, not silently resolved
- [x] Public-safe: no confidential or unverifiable information

## Traceability

| Requirement            | Source                                                                                                                                                                                                                                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-001, FR-002         | Shahid N. Shah, direct statement, 2026-11-27 (repository is public; config never in the repo)                                                                                                                                                                                                                                     |
| FR-003                 | Shahid N. Shah, direct statement, 2026-11-27 ("detect and advise only")                                                                                                                                                                                                                                                           |
| FR-004 to FR-006       | Shahid N. Shah, direct statement, 2026-11-27 ("make sure everything you do is idempotent")                                                                                                                                                                                                                                        |
| FR-007, FR-008         | Shahid N. Shah, direct statements, 2026-11-27 (platforms; Bun 1.4+)                                                                                                                                                                                                                                                               |
| FR-009                 | Shahid N. Shah, direct statement, 2026-11-27 ("be strict `$XDG`")                                                                                                                                                                                                                                                                 |
| FR-010 to FR-012       | Shahid N. Shah, direct statements, 2026-11-27 (`shell` emit; bash, zsh, fish, pwsh; Oh My Posh)                                                                                                                                                                                                                                   |
| FR-013                 | Shahid N. Shah, direct statement, 2026-11-27 (secrets clarification)                                                                                                                                                                                                                                                              |
| FR-014                 | Shahid N. Shah, direct statement, 2026-11-27 (`$WORKSPACES_HOME`)                                                                                                                                                                                                                                                                 |
| FR-015, FR-016         | Shahid N. Shah, direct statements, 2026-11-27 (keep agent defaults; add `workshop update`)                                                                                                                                                                                                                                        |
| FR-017                 | Shahid N. Shah, direct statement, 2026-11-27 (add an ontology to this repository)                                                                                                                                                                                                                                                 |
| FR-018, FR-019, FR-021 | Shahid N. Shah, direct statement, 2026-11-27 (profile.d, type-safe merge, command hooks with env passthrough)                                                                                                                                                                                                                     |
| FR-020, FR-022         | Shahid N. Shah, direct statement, 2026-11-27 (environment selectors first, fingerprint when needed, hostnames allowed); private-only rule proposed by Claude                                                                                                                                                                      |
| FR-023                 | Shahid N. Shah, decision, 2026-11-27 ("Yes, pinned and checksummed"; later superseded: Bun and Oh My Posh track latest, 2026-11-28)                                                                                                                                                                                               |
| FR-069                 | Shahid N. Shah, direct statement, 2026-11-27 (use zoxide; do not override `cd`; add `cdz`)                                                                                                                                                                                                                                        |
| FR-070 to FR-072       | Shahid N. Shah, direct statement, 2026-11-27 (a fish-like `cd` selector, fish-like experience in other shells, the best history command; plan approved with "proceed")                                                                                                                                                            |
| FR-073 to FR-075       | Shahid N. Shah, direct statements, 2026-11-27 (`workshop profile catalog`; a `profile.d/*.ts.md` guide per profile, linked from GitHub, since profiles like smbd install differently per machine; asked for a lightweight way for profiles to suggest installs; plan approved with "proceed")                                     |
| FR-076, FR-077         | Shahid N. Shah, direct statements, 2026-11-27 (an osQuery profile.d entry; not installed by default, available in the catalog, found when osqueryd is running or osqueryi is on PATH; plan approved with "proceed")                                                                                                               |
| FR-094                 | Shahid N. Shah, direct statement, 2026-11-28 ("finish whatever is unfinished"; ssh extraction from the approved plan)                                                                                                                                                                                                             |
| FR-103                 | Shahid N. Shah, direct statement, 2026-12-01 (replace plax with workshop: Windows Terminal profiles for SSH hosts found on the LAN, as a generic feature)                                                                                                                                                                         |
| FR-102                 | Shahid N. Shah, direct statement, 2026-11-29 ("osquery should be installed in workshop by default with default integration to any utilities that we already have installed by mise")                                                                                                                                              |
| FR-101                 | Shahid N. Shah, direct statement, 2026-11-29 ("cut [the README] to something short and sweet ... for the full documentation we need a GitHub Pages site")                                                                                                                                                                         |
| FR-100                 | Shahid N. Shah, direct statement, 2026-11-29 ("a good way to list GitHub repos I have access to ... use workshop git add on those"; "go")                                                                                                                                                                                         |
| FR-099                 | Shahid N. Shah, direct statement, 2026-11-29 ("add a new workshop git adopt ... asks one at a time")                                                                                                                                                                                                                              |
| FR-098                 | Shahid N. Shah, direct statement, 2026-11-29 ("whenever workshop update is used, refresh all caches just in case")                                                                                                                                                                                                                |
| FR-097                 | Shahid N. Shah, direct statement, 2026-11-28 ("aggressive adversarial review ... be creative about how mise can and should be utilized"; "proceed with all")                                                                                                                                                                      |
| FR-096                 | Shahid N. Shah, direct statements, 2026-11-28 ("should doctor wrap mise commands"; "add at the end of doctor some colorful examples of how to interrogate mise")                                                                                                                                                                  |
| FR-095                 | Shahid N. Shah, direct statement, 2026-11-28 ("Run real Traefik and other deps in CI/CD that's not in the critical path during development")                                                                                                                                                                                      |
| FR-093                 | Shahid N. Shah, direct statement, 2026-11-28 (a thin AGENTS.md in $HOME by default so an agent that joins knows how to operate the workshop; configurable location and on/off; never overwrite unless it is ours)                                                                                                                 |
| FR-092                 | Shahid N. Shah, direct statement, 2026-11-28 (`workshop pins`, proposing new Bun, Oh My Posh and mise versions for review, "all the 'Other changes worth making'")                                                                                                                                                                |
| FR-091                 | Shahid N. Shah, direct statement, 2026-11-28 (`workshop mcp`, exposing only the query commands to agents read-only, "all the 'Other changes worth making'")                                                                                                                                                                       |
| FR-090                 | Shahid N. Shah, direct statement, 2026-11-28 (proxier emitting Caddy, nginx and Cloudflare Tunnel configuration, and a JSON Schema for the /.service documents, "all the 'Other changes worth making'")                                                                                                                           |
| FR-089                 | Shahid N. Shah, direct statement, 2026-11-28 (refactor reusable pieces such as worktree handling out of the CLI, "all in that order")                                                                                                                                                                                             |
| FR-088                 | Shahid N. Shah, direct statement, 2026-11-28 (refactor reusable pieces such as the document and ontology generator out of the repository tooling, "all in that order")                                                                                                                                                            |
| FR-087                 | Shahid N. Shah, direct statement, 2026-11-28 (refactor reusable pieces such as detect-and-advise out of the CLI, "all in that order")                                                                                                                                                                                             |
| FR-086                 | Shahid N. Shah, direct statement, 2026-11-28 (refactor reusable pieces such as the idempotent step engine out of the CLI, "all in that order")                                                                                                                                                                                    |
| FR-081 to FR-085       | Shahid N. Shah, direct statements, 2026-11-28 (services publish `/.service/traefik.ts.json` and `health.ts.json`, `.ts` sources may compute from the environment; a single configurable `proxier.ts` anyone can include, Traefik as the HTTP provider; a `service` profile; plan approved with "add proxier and service profile") |
| FR-078 to FR-080       | Shahid N. Shah, direct statements, 2026-11-28 (a fresh shah/workshop repository, the command renamed `workshop` with alias `shop`, all documents and the ontology generated from algebraically strongly typed TypeScript; plan approved with "proceed")                                                                           |
| FR-066 to FR-068       | Shahid N. Shah, direct statement, 2026-11-27 (anything Omarchy-specific from the earlier desktop-specific workshop goes to an `omarchy-workstation` profile in this repository)                                                                                                                                                   |
| FR-061 to FR-065       | Shahid N. Shah, direct statements, 2026-11-27 (headless features move into the core or into service-detecting profiles; ideas studied from shah/workshop: sign-in hints, agent sessions, the age vault, the private config workspace)                                                                                             |
| FR-058 to FR-060       | Shahid N. Shah, direct statement, 2026-11-27 (`smbd` and `nfs` handled through print and audit, contributed by a service-detecting profile)                                                                                                                                                                                       |
| FR-054 to FR-057       | Shahid N. Shah, direct statements, 2026-11-27 (`workshop efss` for OneDrive, SharePoint, Box, GDrive, Dropbox; no FUSE; read or read-write chosen at `connect`)                                                                                                                                                                   |
| FR-050 to FR-053       | Shahid N. Shah, direct statements, 2026-11-27 (a `service` selector so a profile contributes commands when its tool is present, "so the core stays lean")                                                                                                                                                                         |
| FR-042 to FR-049       | Shahid N. Shah, direct statements, 2026-11-27 (`workshop uninstall`; agent-first improvements: agent mode, `context`, `vscode`, `wt`, `commands`, CI)                                                                                                                                                                             |
| FR-037 to FR-041       | Shahid N. Shah, direct statement, 2026-11-27 (`exa` by default with `tree`; `.workshop.profile.ts` per-directory profiles; `workshop profile safe`)                                                                                                                                                                               |
| FR-036                 | Shahid N. Shah, direct statement, 2026-11-27 (`workshop update` should re-source the profile, or explain how)                                                                                                                                                                                                                     |
| FR-033 to FR-035       | Shahid N. Shah, direct statement, 2026-11-27 (Nerd Fonts in Windows Terminal; `workshop ux fonts`)                                                                                                                                                                                                                                |
| FR-027 to FR-032       | Shahid N. Shah, direct statements, 2026-11-27 (mise, tools, GitHub sign-in, `workshop ssh`)                                                                                                                                                                                                                                       |
| FR-024 to FR-026       | Shahid N. Shah, direct statements, 2026-11-27 (Debian 13 acceptance run)                                                                                                                                                                                                                                                          |
