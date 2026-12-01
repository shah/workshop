#!/bin/sh
# workshop bootstrap for Linux (any distribution), WSL and macOS.
#
#   curl -fsSL https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.sh | sh
#   sh install/bootstrap.sh              # from a checkout of github.com/shah/workshop
#
# Safe to re-run. It needs git (it stops with the install command when git
# is missing), makes sure Bun 1.4+ is present (mise installs the latest Bun;
# mise itself is the one pinned download, checked by SHA-256 and kept under
# ~/.local/share/workshop/bin, no sudo), clones shah/workshop to
# $WORKSPACES_HOME/github.com/shah/workshop (or fast-forwards it), and runs
# `workshop apply` from that checkout. A second run reports "No changes
# needed." Set WORKSHOP_REF to a branch, tag or commit to try something other
# than main. Arguments are passed to `workshop apply`.
set -eu

MISE_VERSION=2026.11.14
OWNER=shah
REPO=workshop
DIRECTORY=src

say() { printf 'workshop bootstrap: %s\n' "$*" >&2; }
die() { say "$*"; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

home=${HOME:?HOME must be set}
xdg() { # VARIABLE fallback -> an absolute XDG base, ignoring relative values as the spec says
  eval "value=\${$1-}"
  case $value in
    /*) printf '%s\n' "$value" ;;
    *) printf '%s/%s\n' "$home" "$2" ;;
  esac
}
cache_dir="$(xdg XDG_CACHE_HOME .cache)/workshop"
mise_home=$(xdg XDG_DATA_HOME .local/share)/workshop/bin

# One download attempt. curl's own --retry skips errors such as a timeout mid-transfer.
fetch_once() { # URL DEST [HEADER]
  if have curl; then
    if [ $# -gt 2 ]; then curl -fsSL --connect-timeout 20 -H "$3" -o "$2" "$1"; else curl -fsSL --connect-timeout 20 -o "$2" "$1"; fi
  elif have wget; then
    if [ $# -gt 2 ]; then wget -q --header="$3" -O "$2" "$1"; else wget -q -O "$2" "$1"; fi
  else
    die "needs curl or wget"
  fi
}

fetch() { # URL DEST [HEADER]: three attempts, so one dropped connection does not end the install
  attempt=1
  while ! fetch_once "$@"; do
    [ "$attempt" -lt 3 ] || return 1
    attempt=$((attempt + 1))
    sleep 2
  done
}

sha256() {
  if have sha256sum; then sha256sum "$1" | cut -d' ' -f1
  elif have shasum; then shasum -a 256 "$1" | cut -d' ' -f1
  elif have openssl; then openssl dgst -sha256 -r "$1" | cut -d' ' -f1
  else die "needs sha256sum, shasum or openssl to verify downloads"
  fi
}

version_ok() { # VERSION -> true when 1.4.0 or newer
  major=${1%%.*}
  rest=${1#*.}
  minor=${rest%%.*}
  case "$major$minor" in '' | *[!0-9]*) return 1 ;; esac
  [ "$major" -gt 1 ] || { [ "$major" -eq 1 ] && [ "$minor" -ge 4 ]; }
}

install_hint() { # PACKAGE -> the install command for this distribution
  root=sudo
  have sudo || root=
  case $(uname -s) in
    Darwin) printf 'brew install %s' "$1"; return ;;
  esac
  ids=$( (. /etc/os-release 2>/dev/null && printf '%s %s' "${ID-}" "${ID_LIKE-}") || true)
  cmd=
  case " $ids " in
    *" debian "* | *" ubuntu "*) cmd="apt-get update && apt-get install -y $1" ;;
    *" fedora "* | *" rhel "* | *" centos "*) cmd="dnf install -y $1" ;;
    *" arch "*) cmd="pacman -S --needed $1" ;;
    *" alpine "*) cmd="apk add $1" ;;
    *" suse "* | *" opensuse "*) cmd="zypper install -y $1" ;;
    *) printf 'your package manager (package %s)' "$1"; return ;;
  esac
  if [ -n "$root" ]; then
    printf '%s' "sudo $cmd" | sed 's/&& /\&\& sudo /'
  else
    printf "su -c '%s'" "$cmd"
  fi
}

mise_target() { # -> the mise release file suffix for this OS and CPU
  os=$(uname -s)
  arch=$(uname -m)
  case $os in
    Linux) os=linux ;;
    Darwin) os=macos ;;
    *) die "unsupported OS $os (on Windows, use bootstrap.ps1)" ;;
  esac
  case $arch in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) die "unsupported CPU $arch" ;;
  esac
  target=$os-$arch
  if [ "$os" = linux ] && { [ -f /etc/alpine-release ] || ldd --version 2>&1 | grep -qi musl; }; then
    target=$target-musl
  fi
  printf '%s\n' "$target"
}

mise_sha256() { # pinned checksums from the mise v2026.11.14 release SHASUMS256.txt
  case $1 in
    linux-x64) echo 6fa596291e9758106f761fea4f8e7fac6c3e7ff4714d5c0b9a76e16068db14f6 ;;
    linux-x64-musl) echo 3b2dbc7011bfd96c4b1160db2bca9f0937f226cc61ae5beddfd1fec536e81b2a ;;
    linux-arm64) echo 7bd3b2d5ffff077a7662ba186c09600e5b40c1eee9df0c264ed67642ce0a8698 ;;
    linux-arm64-musl) echo 7a5252b6a4f30baa96486234e9f217c9f9aaef2343f32b744cd1a54fb4248268 ;;
    macos-x64) echo 7f38115f28c6cef9d344bc528670d1033d24a9385455013768e78ad6203d9791 ;;
    macos-arm64) echo ad39dddb61236cc546ecbd0294aa3fc72a5ae7f1f8c7e6dc6fd4211f99eb3b79 ;;
    *) return 1 ;;
  esac
}

# Bun comes from mise, so the only download this script verifies is mise itself.
ensure_mise() { # -> sets MISE
  found=$(command -v mise 2>/dev/null || true)
  if [ -n "$found" ]; then MISE=$found; return 0; fi
  MISE=$mise_home/mise
  target=$(mise_target)
  expected=$(mise_sha256 "$target") || die "no pinned checksum for mise-$target"
  if [ -x "$MISE" ] && [ "$(sha256 "$MISE")" = "$expected" ]; then return 0; fi
  mkdir -p "$mise_home"
  say "downloading mise $MISE_VERSION ($target)"
  fetch "https://github.com/jdx/mise/releases/download/v$MISE_VERSION/mise-v$MISE_VERSION-$target" "$MISE.part"
  if [ "$(sha256 "$MISE.part")" != "$expected" ]; then
    rm -f "$MISE.part"
    die "mise checksum mismatch; nothing was installed"
  fi
  chmod 755 "$MISE.part"
  mv -f "$MISE.part" "$MISE"
}

# Sets RUN_BUN to the words that run Bun 1.4+: one already on PATH, else the latest Bun through mise.
ensure_bun() {
  candidate=$(command -v bun 2>/dev/null || true)
  if [ -n "$candidate" ] && version_ok "$("$candidate" --version 2>/dev/null || true)"; then
    RUN_BUN=$candidate
    return 0
  fi
  ensure_mise
  say "installing the latest Bun with mise"
  hint=
  [ -f /etc/alpine-release ] && hint=" (on Alpine, first: apk add libstdc++ libgcc)"
  # Run from $HOME with no project settings: a project's mise.toml (say, locked = true) must not affect this.
  # GitHub's download servers now and then hand back a damaged file, so a failed install gets two more tries.
  RUN_BUN=
  for attempt in 1 2 3; do
    RUN_BUN=$(cd "$HOME" && MISE_LOCKED=0 "$MISE" exec bun@latest -- sh -c 'command -v bun') && [ -x "$RUN_BUN" ] && break
    RUN_BUN=
    [ "$attempt" -lt 3 ] && { say "mise could not install Bun; trying again"; sleep 2; }
  done
  [ -n "$RUN_BUN" ] || die "mise could not install Bun$hint"
}

workspaces_root() { # $WORKSPACES_HOME, else ~/Work on Omarchy, else ~/workspaces
  if [ -n "${WORKSPACES_HOME-}" ]; then printf '%s\n' "$WORKSPACES_HOME"; return; fi
  if have omarchy || [ -d "$(xdg XDG_DATA_HOME .local/share)/omarchy" ]; then
    printf '%s/Work\n' "$home"
  else
    printf '%s/workspaces\n' "$home"
  fi
}

ensure_git() {
  have git && return 0
  if [ "$(uname -s)" = Darwin ]; then
    die "needs git. Install it with: xcode-select --install, then re-run"
  fi
  die "needs git. Install it with: $(install_hint git), then re-run"
}

ensure_checkout() { # -> sets CHECKOUT to a clone of shah/workshop, fast-forwarded
  url=${WORKSHOP_URL:-https://github.com/$OWNER/$REPO.git}
  ref=${WORKSHOP_REF:-}
  CHECKOUT=$(workspaces_root)/github.com/$OWNER/$REPO
  if [ ! -e "$CHECKOUT" ]; then
    mkdir -p "$(dirname "$CHECKOUT")"
    say "cloning $OWNER/$REPO into $CHECKOUT"
    git clone --quiet "$url" "$CHECKOUT" || die "could not clone $url"
  else
    [ -d "$CHECKOUT/.git" ] || die "$CHECKOUT exists but is not a git checkout; move it away and re-run"
    origin=$(git -C "$CHECKOUT" remote get-url origin 2>/dev/null || true)
    case $origin in
      "$url" | */"$OWNER/$REPO" | */"$OWNER/$REPO.git" | *:"$OWNER/$REPO" | *:"$OWNER/$REPO.git") ;;
      *) die "$CHECKOUT is a checkout of something other than $OWNER/$REPO; move it away and re-run" ;;
    esac
  fi
  if [ -n "$ref" ]; then
    git -C "$CHECKOUT" fetch --quiet origin "$ref" || die "could not fetch $ref from $url"
    git -C "$CHECKOUT" checkout --quiet --detach FETCH_HEAD
    return 0
  fi
  # No ref asked for: follow main, but never disturb work in progress.
  branch=$(git -C "$CHECKOUT" symbolic-ref --quiet --short HEAD 2>/dev/null || true)
  if [ "$branch" != main ]; then
    say "$CHECKOUT is not on main (${branch:-detached}); using it as it is"
  elif [ -n "$(git -C "$CHECKOUT" status --porcelain)" ]; then
    say "$CHECKOUT has local changes; using it as it is"
  else
    git -C "$CHECKOUT" fetch --quiet origin main || die "could not fetch main from $url"
    git -C "$CHECKOUT" merge --quiet --ff-only FETCH_HEAD ||
      say "$CHECKOUT has diverged from origin/main; using it as it is"
  fi
}

main() {
  ensure_git
  ensure_mise # the one binary workshop installs itself, even when Bun is already here
  ensure_bun
  # From a checkout: run the workshop.ts next to this file.
  if [ -f "$0" ]; then
    here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
    if [ -f "$here/workshop.ts" ]; then
      exec $RUN_BUN --no-env-file "$here/workshop.ts" apply --yes "$@"
    fi
  fi
  # Piped from the network: the checkout is the source.
  ensure_checkout
  exec $RUN_BUN --no-env-file "$CHECKOUT/$DIRECTORY/workshop.ts" apply --yes "$@"
}

main "$@"
