<!-- Generated from model/guides/ollama.ts by tools/gen.ts. Do not edit by hand: change the model and run `bun run gen`. -->

# ollama: Local models

Guide for `src/profile.d/ollama.ts`. Read it from your terminal with `workshop profile catalog ollama --docs`.

## What it is

The `workshop ollama` command group: is the local [ollama](https://ollama.com) server answering, which models does it have, and pull more.

## When it applies

Wherever the `ollama` command is on PATH. A machine without local models stays lean; the group is listed but exits 2.

## How it works

`status` asks the local server and lists its models. `pull <model>` runs `ollama pull`, which can download gigabytes, so workshop refuses to do it for an AI agent and refuses names that look like options.

## Install

`workshop profile catalog ollama` prints the package command where one exists (Homebrew, Arch, winget). On other systems use the installer on ollama.com.

## Use it

`workshop ollama status` (add `--json` for scripts), `workshop ollama pull llama3.2`, `workshop ollama pull qwen2.5-coder:7b`.

## Turn it off

Uninstall ollama. A shipped profile can't be switched off by editing it (the next `workshop apply` restores it). To override what it sets, put the same setting in `~/.config/workshop/workshop.conf.ts`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).

## Troubleshooting

`status` says the server isn't answering: start it (`ollama serve`, or the desktop app, or `systemctl start ollama`). Large pulls can take long on slow links; run them in a separate terminal.
