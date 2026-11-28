/**
 * advisor: detect what a machine is, and say exactly how to install things.
 *
 * It never installs anything and never runs `sudo`. It reads the facts it is
 * given (the platform, `/etc/os-release` text, which commands exist) and
 * returns a command the owner can paste: `sudo apt-get install ...` on Debian,
 * `su -c '...'` where there is no `sudo`, `brew install` on macOS, `winget`
 * on Windows. A tool that has no package for the machine's manager gets a
 * fallback sentence instead of "use your package manager".
 *
 * One file, no dependencies beyond `node:` and Bun, no knowledge of workshop.
 * The functions are pure: the caller reads the disk and `PATH` and passes in
 * what it found, so every branch is testable without that machine.
 */
export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}

export const managers = [
  "apt",
  "dnf",
  "pacman",
  "apk",
  "zypper",
  "brew",
  "winget",
  "omarchy",
] as const;
export type Manager = (typeof managers)[number];

export type OperatingSystem = "linux" | "wsl" | "macos" | "windows";

// ---------------------------------------------------------------------------
// What the machine is
// ---------------------------------------------------------------------------

export interface OsRelease {
  readonly id: string;
  readonly idLike: readonly string[];
  /** `PRETTY_NAME`, e.g. "Debian GNU/Linux 13 (trixie)". */
  readonly name: string | undefined;
}

const unquote = (value: string): string => value.trim().replace(/^"|"$/g, "");

/** The fields of `/etc/os-release` that decide a package manager. */
export function parseOsRelease(text: string): OsRelease {
  const field = (key: string): string =>
    unquote(new RegExp(`^${key}=(.*)$`, "m").exec(text)?.[1] ?? "");
  const name = field("PRETTY_NAME");
  return {
    id: field("ID").toLowerCase(),
    idLike: field("ID_LIKE")
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word !== ""),
    name: name === "" ? undefined : name,
  };
}

/** The ids a distribution answers to: its own, then the ones it says it is like. */
export const distroIds = (release: OsRelease): readonly string[] =>
  [release.id, ...release.idLike].filter((id) => id !== "");

export interface MachineFacts {
  readonly platform: OperatingSystem;
  readonly omarchy: boolean;
  readonly release: OsRelease | undefined;
  /** Does this command resolve on PATH? */
  readonly has: (command: string) => boolean;
}

/** Which package manager belongs to this machine, if one can be named. */
export function managerFor(facts: MachineFacts): Manager | undefined {
  switch (facts.platform) {
    case "windows":
      return facts.has("winget") ? "winget" : undefined;
    case "macos":
      return "brew";
    case "linux":
    case "wsl":
      break;
    default:
      return assertNever(facts.platform);
  }
  if (facts.omarchy) return "omarchy";
  const ids = facts.release === undefined ? [] : distroIds(facts.release);
  const is = (...names: string[]): boolean =>
    ids.some((id) => names.includes(id));
  if (is("debian", "ubuntu")) return "apt";
  if (is("fedora", "rhel", "centos")) return "dnf";
  if (is("arch")) return "pacman";
  if (is("alpine")) return "apk";
  if (is("suse", "opensuse", "opensuse-leap", "opensuse-tumbleweed"))
    return "zypper";
  return facts.has("brew") ? "brew" : undefined;
}

/** "Debian GNU/Linux 13 (trixie)", or a plain description when nothing better is known. */
export function systemName(facts: MachineFacts): string {
  switch (facts.platform) {
    case "windows":
      return "Windows";
    case "macos":
      return "macOS";
    case "linux":
    case "wsl":
      return (
        facts.release?.name ??
        facts.release?.id ??
        (facts.platform === "wsl" ? "WSL" : "Linux")
      );
    default:
      return assertNever(facts.platform);
  }
}

// ---------------------------------------------------------------------------
// What to type
// ---------------------------------------------------------------------------

export interface InstallOptions {
  /** False where there is no `sudo`: the command becomes `su -c '...'`. */
  readonly hasSudo?: boolean;
  /**
   * Packages that come from somewhere else on this manager, by package name:
   * `{ "oh-my-posh": "omarchy pkg aur add oh-my-posh-bin" }` replaces the
   * default `omarchy pkg add oh-my-posh`.
   */
  readonly overrides?: Readonly<Record<string, string>>;
}

/** The command that installs `packages` with `manager`. Paste-ready, never run by advisor. */
export function installCommand(
  manager: Manager,
  packages: readonly string[],
  options: InstallOptions = {},
): string {
  const list = packages.join(" ");
  const hasSudo = options.hasSudo ?? true;
  const asRoot = (command: string): string =>
    hasSudo ? `sudo ${command}` : `su -c '${command}'`;
  switch (manager) {
    case "apt":
      return hasSudo
        ? `sudo apt-get update && sudo apt-get install -y ${list}`
        : `su -c 'apt-get update && apt-get install -y ${list}'`;
    case "dnf":
      return asRoot(`dnf install -y ${list}`);
    case "pacman":
      return asRoot(`pacman -S --needed ${list}`);
    case "apk":
      return asRoot(`apk add ${list}`);
    case "zypper":
      return asRoot(`zypper install -y ${list}`);
    case "brew":
      return `brew install ${list}`;
    case "winget":
      return packages
        .map((name) => `winget install --id ${name} -e`)
        .join("; ");
    case "omarchy":
      return packages
        .map((name) => options.overrides?.[name] ?? `omarchy pkg add ${name}`)
        .join("; ");
    default:
      return assertNever(manager);
  }
}

export interface Need {
  readonly tool: string;
  /** Package name per manager. */
  readonly packages: Readonly<Partial<Record<Manager, string>>>;
  /** What to say where this manager has no package. */
  readonly fallback?: string;
}

/**
 * Advice for tools that are missing: one install command for everything the
 * manager can supply, then a sentence for each tool it cannot.
 */
export function advise(
  needs: readonly Need[],
  manager: Manager | undefined,
  system: string,
  options: InstallOptions = {},
): string[] {
  const supplied: string[] = [];
  const rest: string[] = [];
  for (const need of needs) {
    const name = manager === undefined ? undefined : need.packages[manager];
    if (name !== undefined) supplied.push(name);
    else
      rest.push(
        need.fallback ??
          `${need.tool}: no ${manager ?? "known"} package on ${system}; install it from its project's releases.`,
      );
  }
  return [
    ...(manager !== undefined && supplied.length > 0
      ? [installCommand(manager, supplied, options)]
      : []),
    ...rest,
  ];
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

/** First dotted version number a tool prints, e.g. "2.47.3" from "git version 2.47.3". */
export function parseVersion(text: string): string | undefined {
  return /\d+(?:\.\d+)+/.exec(text)?.[0];
}

/** Is `actual` at least `minimum`? Compares the first three numeric parts. */
export function versionAtLeast(actual: string, minimum: string): boolean {
  const parts = (text: string): number[] =>
    text.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const a = parts(actual);
  const m = parts(minimum);
  for (let i = 0; i < 3; i++) {
    const have = a[i] ?? 0;
    const want = m[i] ?? 0;
    if (have !== want) return have > want;
  }
  return true;
}
