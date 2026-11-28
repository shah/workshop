#!/usr/bin/env bash
# Phase 0 spike: answers the open questions about mise before workshop is built
# on it. Runs only in CI (.github/workflows/mise-spike.yml) in a throwaway HOME.
# Every probe prints what it saw and never fails the job; the log is the result.
set -u
root="$(mktemp -d)"
export HOME="$root/home" USERPROFILE="$root/home"
export XDG_CONFIG_HOME="$HOME/xdg-config" XDG_DATA_HOME="$HOME/xdg-data" XDG_CACHE_HOME="$HOME/xdg-cache" XDG_STATE_HOME="$HOME/xdg-state"
mkdir -p "$HOME"
# mise trusts everything when CI or MISE_YES is set, and the CI action sets both
# plus a trusted path, which would hide the trust answers.
unset CI MISE_YES MISE_TRUSTED_CONFIG_PATHS
probe() { echo; echo "::group::$*"; }
end() { echo "::endgroup::"; }

probe "mise version"; mise --version; end

probe "Q3 where mise looks with XDG_CONFIG_HOME set"
mise doctor 2>&1 | grep -iE "config|data|state|cache|activated|shims" | head -20
mise config ls 2>&1 | head; end

probe "Q1 trust: path-only or content-hash"
d="$root/proj"; mkdir -p "$d"; cd "$d"
printf '[env]\nFOO = "one"\n' > mise.toml
echo "-- untrusted, non-interactive (expect a trust error):"; mise env 2>&1 | head -5
mise trust "$d/mise.toml" 2>&1; echo "-- trusted:"; mise env 2>&1 | grep FOO
printf '[env]\nFOO = "one"\nBAR = "two"\n' > mise.toml
echo "-- edited after trust (BAR printed = trust survived the edit; an error = it did not):"; mise env 2>&1 | head -5
mise trust --show 2>&1 | head; end

probe "Q6 MISE_SAFE=1 on a trusted directory"
mise trust "$d/mise.toml" >/dev/null 2>&1
echo "-- normal:"; mise env 2>&1 | grep -E "FOO|BAR"
echo "-- safe (nothing should print):"; MISE_SAFE=1 mise env 2>&1 | grep -E "FOO|BAR|safe|trust" ; end

probe "Q2 Bun and TypeScript tasks"
mkdir -p "$root/bunproj/mise-tasks"; cd "$root/bunproj"
printf '[tools]\nbun = "1.4.4"\n[tasks.viatoml]\nrun = "bun hello.ts"\n' > mise.toml
printf 'console.log("hello from bun", process.platform);\n' > hello.ts
printf '#!/usr/bin/env bun\n//MISE description="a bun file task"\nconsole.log("file task", process.platform);\n' > mise-tasks/filetask
chmod +x mise-tasks/filetask
mise trust >/dev/null 2>&1; mise install 2>&1 | tail -3
echo "-- toml task:"; mise run viatoml 2>&1 | tail -3
echo "-- file task:"; mise run filetask 2>&1 | tail -3
mise tasks ls 2>&1 | head; end

probe "Q4 lockfile, checksums and provenance for the default tools"
mkdir -p "$root/lockproj"; cd "$root/lockproj"
cat > mise.toml <<'T'
[settings]
lockfile = true
[tools]
oh-my-posh = "latest"
jq = "latest"
gh = "latest"
ripgrep = "latest"
fd = "latest"
bat = "latest"
fzf = "latest"
yq = "latest"
delta = "latest"
direnv = "latest"
"aqua:eza-community/eza" = "latest"
bun = "1.4.4"
T
mise trust >/dev/null 2>&1
for try in 1 2; do mise lock --platform linux-x64,linux-arm64,macos-x64,macos-arm64,windows-x64,windows-arm64 2>&1 | tail -8 && [ -f mise.lock ] && break; echo "-- retry $try"; done
echo "-- lock file entries without a checksum:"; grep -c "checksum" mise.lock; grep -B3 -A6 "oh-my-posh" mise.lock | head -30
for t in oh-my-posh jq gh ripgrep fd bat fzf yq delta direnv aqua:eza-community/eza bun; do echo "== $t"; mise tool "$t" 2>&1 | grep -iE "backend|security|provenance|checksum" ; done
echo "-- locked install:"; MISE_LOCKED=1 mise install 2>&1 | tail -5; end

probe "Q5 install-script generator and its checksum handling"
mise generate install-script --version "$(mise --version | awk '{print $1}')" 2>&1 | grep -inE "sha256|checksum|minisign|gpg" | head -12; end

probe "Q7 age-encrypted SOPS file without the sops binary on PATH"
mkdir -p "$root/sopsproj"; cd "$root/sopsproj"
cat > mise.toml <<'T'
[tools]
age = "latest"
sops = "latest"
T
mise trust >/dev/null 2>&1; mise install 2>&1 | tail -2
eval "$(mise env --shell bash 2>/dev/null)" 2>/dev/null
mkdir -p "$XDG_CONFIG_HOME/mise"
mise x -- age-keygen -o "$XDG_CONFIG_HOME/mise/age.txt" 2>&1 | tail -2
pub="$(mise x -- age-keygen -y "$XDG_CONFIG_HOME/mise/age.txt" 2>/dev/null)"
printf '{"DEMO_SECRET":"s3cret-value"}\n' > plain.json
mise x -- sops --encrypt --age "$pub" --input-type json --output-type json plain.json > .env.json 2>&1; head -c 120 .env.json; echo
printf '[env]\n_.file = { path = ".env.json", redact = true }\n' > mise.toml
mise trust >/dev/null 2>&1
echo "-- sops hidden from PATH:"
PATH="$(printf '%s' "$PATH" | tr ':' '\n' | grep -v shims | paste -sd: -)" mise env 2>&1 | head -5
echo "-- redaction in a task:"
printf '[env]\n_.file = { path = ".env.json", redact = true }\n[tasks.show]\nrun = "echo value is $DEMO_SECRET"\n' > mise.toml
mise run show 2>&1 | head -5; end

probe "windows_shim_mode and offline settings"
mise settings ls -a 2>&1 | grep -iE "windows_shim_mode|offline|locked|minimum_release_age|task_run|self_update" | head -20; end
echo "spike done"
