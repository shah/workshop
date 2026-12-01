<!-- Generated from model/docs/agents.ts by tools/gen.ts. Do not edit by hand: change the model and run `bun run gen`. -->

# Maintaining the Workshop

Rules for a person or an AI agent changing anything in this repository.

## Public repository

- github.com/shah/workshop is public. Never commit secrets, tokens, personal
  email addresses, hostnames, IP addresses, network details or anything
  about a specific machine. Examples use `example.invalid` and placeholders.
- Personal values belong only in the private config
  (`$XDG_CONFIG_HOME/workshop/workshop.conf.ts`). Never read it into tests,
  screenshots, diagnostics or commits. Output paths with `~`, not a home
  directory that names an account.

## Design rules

- Nothing descriptive is written by hand. The README, AGENTS.md, the
  specification, the profile guides and the ontology are generated from the
  typed model in `model/` (and, for the ontology, from the code itself) by
  `bun run gen`. Change the model, regenerate, commit both. Never edit a
  generated file; `bun run check` fails when one is stale. The model and the
  tools are strict TypeScript: no `any`, no `as` casts, tagged unions with
  exhaustive `switch` ending in `assertNever`.
- The document, sync and Turtle engine is `packages/docgen`; `tools/gen.ts`
  and `tools/ontology.ts` only say what to generate, and `model/doc.ts` just
  re-exports the algebra. Standalone engines live in `src/lib/` (`steps.ts`: plan and apply file
  steps; `advisor.ts`: detect the machine, advise installs;
  `worktrees.ts`: git worktrees for parallel work; `ssh.ts`: keys, session and sshd parsing; `mcp.ts`; `pins.ts`) (and `bin/proxier.ts`, a standalone tool with its own tests). Each is one file that imports nothing
  from workshop, has a `*.test.ts` beside it, and is installed by `apply`
  (tests are not). `bun run unit` runs them. Keep behavior in
  `src/workshop.ts` and the self-test in
  `src/workshop.selftest.ts`. `install/bootstrap.sh` (POSIX `sh`) and
  `install/bootstrap.ps1` (Windows PowerShell 5.1 and PowerShell 7) stay
  thin: require git, get Bun, clone or fast-forward the shah/workshop
  checkout, run `apply` from it.
- The checkout is the source and git is required: no tarball download, no
  fallback, no migration or backward-compatibility code for earlier install
  methods. `update` is fetch, preview from a worktree, `merge --ff-only`,
  `apply`, and refuses on a dirty, detached or diverged checkout. The
  installed CLI is a copy; there is no `dev on|off` symlink mode.
- The type check runs on TypeScript 7 or later (pinned in
  `tools/typecheck/package.json`), with `verbatimModuleSyntax`,
  `erasableSyntaxOnly`, `noPropertyAccessFromIndexSignature` (use
  `record["key"]`, not `record.key`) and `isolatedModules` on: no enums, namespaces or
  parameter properties, and `import type` for types. The syntax-tree lint
  uses the TypeScript 6 compatibility package, because TypeScript 7's own
  API is still unstable. Adopt new type-safety options as they appear.
- Model choices as tagged unions (`kind` fields) and handle them with
  exhaustive `switch` statements ending in `assertNever`.
- Every command must be idempotent. `plan` computes only the steps that
  differ from disk; `apply` writes them atomically; a second `apply`,
  bootstrap, `git` or `config set-secret` with the same input changes
  nothing. Never overwrite the private config after seeding it, and fill
  only unset keys in other tools' settings. The exception is Claude Code's
  `~/.claude/settings.json` and Codex's `~/.codex/config.toml`: workshop writes each only when the file does not
  exist (and never a sandbox block where Claude Code has no sandbox, such as
  native Windows); an existing file is never changed, and `doctor` and `apply`
  print the keys it would suggest.
- Paths follow the XDG Base Directory spec strictly on every OS.
- Startup files get one marked block. Everything else comes from
  `workshop shell`, guarded so it never overrides what the user already has.
- Detect and advise; never install system packages or use `sudo`. Advice
  names the distribution and gives its exact command (and `su -c` when there
  is no `sudo`), never "use your package manager". The only binary workshop
  installs itself is mise, a pinned release verified by SHA-256 into the user's
  account (bootstraps); mise installs everything else, Bun and Oh My Posh at
  latest. Bumping mise means new checksums from the release; the ontology follows
  from the code.
- `src/profile.d/*.ts` holds environment setups only. Each file exports
  a typed `selector` and `config` and/or `hooks`, and optionally `commands`
  (a command group whose code lives in `src/ext/` and loads lazily; keep
  the profile file thin). A `service` selector is allowed only on a
  commands-only profile, never alongside `config` or `hooks`. Never use
  `hostname` or `machine` selectors here: they belong in
  the private profile.d. The ontology lists every file as a `ws:Profile`
  with its top-level selector kind, read from the file itself.
- Runtime state lives in `$XDG_STATE_HOME/workshop/state.json`, typed by
  `State` and validated on read; damaged state is treated as empty. Shell
  greetings (`workshop shell <shell> --greet`) write only to stderr and must
  never fail a shell.
- Before building anything, check whether mise already does it. The README
  section "Where mise stops and workshop starts" lists what was reviewed and why
  `[shell_alias]`, `mise bootstrap` and `[dotfiles]` are not used yet: they stop at
  bash, zsh and fish and at Unix files, and workshop must work in PowerShell on
  Windows 11. Revisit it when that changes. The repository's own tasks are in
  `mise.toml` (`mise run check`, `mise run all`).
- mise owns the developer tools. workshop owns only
  `$XDG_CONFIG_HOME/mise/conf.d/workshop.toml`; never touch the user's
  `config.toml`. The `tools` step (`mise install`) runs last. Bumping
  `miseRelease` needs every target's SHA-256 from the release's
  `SHASUMS256.txt`. Never stub mise: the self-test runs the real one (it needs
  network, and a GitHub token in CI) with one shared `MISE_DATA_DIR`, so each
  tool downloads once per run. Bun and Oh My Posh track `latest`.
- The `workshop ssh` commands never run `sshd` changes: `harden` only prints.
- A directory's `mise.toml` is mise's: `workshop profile allow` only runs
  `mise trust`, and only for a person, with NO limits on purpose (the owner's
  decision): do not add sandboxing. Keep the 🚨 danger text in `allow`, the
  help and the README. Agent shells get `MISE_SAFE=1`.
- Pin npm dependencies (`commander`, `chalk`, `@clack/prompts`) by exact
  version in `workshop.ts`. `workshop shell` and `workshop exec` must not load
  them.
- `workshop.omp.json` is the coach theme from
  github.com/strategy-coach/workspaces-host
  (`dot_config/oh-my-posh/coach.omp.json`) with two changes: the OS segment shows the
  current user after the logo, and the path segment's
  template shows a host icon and `owner/repo` for folders under
  `$WORKSPACES_HOME/<host>/`. Keep every other byte as upstream, and don't
  reformat it; `.prettierignore` keeps `bun fmt` away from it.
- Every command has an entry in `commandEffects` (a `Record<CommandName, …>`,
  so the compiler insists). A `query` command MUST take `--json`; the
  self-test checks it. Exit codes: 0 success, 1 failure, 2 usage error.
- `workshop mcp` offers only `query` commands that take `--json` and have
  no required argument, each with no arguments of its own. Never add an
  argument, a `change` command or a way to pass flags through it.
- The home `AGENTS.md` (`agentsFile`, `planAgentsFile`) may only be written when
  absent, when it holds our marked block (only the block changes), or with
  `existing: "append"` (only the block is added). Never make it overwrite a file
  that is not ours.
- Agent mode (`runningUnderAgent`) keeps `workshop shell` output plain and
  silent. `profile allow` must keep refusing under `detectedAgent`, which
  `WORKSHOP_AGENT=0` can't switch off. The self-test strips agent variables
  from its environment (`baseEnv`); keep that list in step with
  `agentVariables`.
- `workshop vscode` only fills unset keys and never rewrites a settings file
  it can't parse as strict JSON. `workshop wt prune` only removes clean
  worktrees under `<repo>.wt/` whose remote branch is gone (or, with
  `--merged`, that are merged).
- `signin`, `config set-secret` and `agent start` involve things only the owner can do:
  never read a token, never accept or store a passphrase, and keep refusing
  an agent where the owner must type.
- `omarchy-workstation` may only hold what any Omarchy owner could use:
  no work accounts, tenants or private URLs, and no default-browser change
  (that is a private profile). Keep its hooks idempotent.
- Shell extras (zoxide, fzf, Atuin, zsh plugins, ble.sh, PSReadLine) never
  load for an agent, never run `atuin login` or `register`, and fill Atuin's
  config only where unset. Atuin loads after fzf so Ctrl-R stays Atuin's.
  zsh plugin and ble.sh paths live in `zshPlugins` and `bleFiles`; the shell
  init and `doctor` share them.
- `bin/proxier.ts` stays one file with no imports beyond `node:` and
  Bun, and never imports workshop. It never executes fetched code, never lets a
  document set the backend address or TLS verification, builds Traefik rules
  only from regex-validated values, and leaves out both sides of any name or
  route collision. Keep `serve` on loopback unless a token is set. Its tests
  (`bin/proxier.test.ts`) run on every CI operating system.
- A new `src/profile.d/<name>.ts` needs an `about` export, its name in
  `shippedProfiles` (`model/guide.ts`) and a guide, `model/guides/<name>.ts`,
  registered in `model/guides/index.ts` (the type requires all seven
  sections), and, when it needs something installed, an `install` export.
  The loader, the type checker and the self-test all fail without them.
  `install` is advice: never run it from workshop.
- Install the CLI files last, so a failed apply keeps the old CLI working.

## Before every push

1. `bun run check` passes: strict `tsc` over the whole program, the
   no-`any` and cast limits, every generated file current, the ontology
   parses, and both bootstraps pin the same Bun with the same checksums.
   Run `bun run gen` first if a generated file is stale.
2. `bun run test` passes (`bun --no-env-file src/workshop.ts test`). It runs plan, apply
   and every command twice in a temporary HOME and fails if a second run
   changes anything. `WORKSHOP_SHELLS=bash,zsh,fish,pwsh` forces all four
   startup files there.
3. Bump `cliVersion` in `src/workshop.ts` (semver: patch for fixes and
   docs, minor for features while 0.x) and run `bun run gen`; the ontology
   takes the version from the code.
4. After pushing, `workshop test --remote main` installs it from GitHub with
   `install/bootstrap.sh`, twice.

When bash, zsh, fish or pwsh is installed, the self-test starts it
interactively in the temporary HOME and checks that its startup entry
loads the helpers and exports. With `pwsh` it also runs
`install/bootstrap.ps1` twice (and with `--remote`, `irm | iex` twice). Native
Windows paths (`workshop.cmd`, user PATH, Windows PowerShell 5.1) still need
a real Windows 11 machine when they change.
