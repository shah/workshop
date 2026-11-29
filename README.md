<!-- Generated from model/docs/readme.ts by tools/gen.ts. Do not edit by hand: change the model and run `bun run gen`. -->

# Workshop

**A modern shell and set of creature comforts for everything you do at the
command line, on any modern operating system.** One command sets up a fast
prompt, a sensible shell, the right developer tools and a tidy place for your
Git checkouts, on Linux, WSL, macOS and Windows 11. It is safe to run again
and again, never needs `sudo`, and is written in strictly typed TypeScript.

It is a thin layer over [mise](https://mise.jdx.dev): mise installs and pins
the tools, and workshop adds what mise does not (the shell setup, the prompt,
per-machine profiles, SSH and Git helpers, and settings for AI coding agents).

## Install

Linux, WSL or macOS:

```sh
curl -fsSL https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.sh | sh
```

Windows 11 (PowerShell):

```powershell
irm https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.ps1 | iex
```

Open a new terminal afterwards, then run `workshop doctor`.

## Documentation

Everything else lives on the documentation site: **[https://shah.github.io/workshop/](https://shah.github.io/workshop/)**.

- [Getting started](https://shah.github.io/workshop/getting-started/): what the installer does and what you get
- [How it works](https://shah.github.io/workshop/how-it-works/): the moving parts, with diagrams
- [Recipes](https://shah.github.io/workshop/recipes/): a new laptop, Windows, WSL, a server, secrets, your repositories
- [For agents](https://shah.github.io/workshop/agents/): set up your own workshop, or let an agent do it
- [Reference](https://shah.github.io/workshop/reference/): every command and setting

## Contributing

The documentation, [AGENTS.md](AGENTS.md), the [specification](specs/001-workshop/spec.md)
and the ontology are generated from typed models in `model/`; run `bun run gen`
after changing one, and `bun run check` before you push.
