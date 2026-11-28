/**
 * pins: what is pinned, and whether something newer exists.
 *
 * A pin is a version (and, for downloads, a checksum) written into the source
 * so an install is reproducible. This module only reads: it lists pins and,
 * when asked, looks up the newest release of each on GitHub or npm and says
 * which are behind. It never edits a pin. Bumping one needs the new release's
 * checksums, which the owner reviews; `bump` says where they are.
 *
 * One file, no dependencies, no knowledge of workshop. The network function is
 * a parameter, so tests (and callers behind a proxy) bring their own.
 */
export type PinSource =
  | {
      readonly kind: "github";
      readonly repo: string;
      readonly tagPrefix: string;
    }
  | { readonly kind: "npm"; readonly name: string };

export interface Pin {
  readonly name: string;
  readonly version: string;
  readonly source: PinSource;
  /** Where the checksums for a bump come from, in words. */
  readonly checksums: string;
}

export type Latest =
  | { readonly kind: "version"; readonly version: string }
  | { readonly kind: "unknown"; readonly why: string };

export interface PinStatus {
  readonly name: string;
  readonly pinned: string;
  readonly latest: string | undefined;
  /** True when a newer release exists, false when current, undefined when it could not be checked. */
  readonly behind: boolean | undefined;
  readonly releases: string;
  readonly bump: string;
  readonly error: string | undefined;
}

export type Fetcher = (
  url: string,
  init: {
    readonly headers: Record<string, string>;
    readonly signal: AbortSignal;
  },
) => Promise<Response>;

const numbers = (version: string): number[] =>
  version.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);

/** Is `a` older than `b`? Compares dotted numbers, so 2026.9.1 is older than 2026.11.14. */
export function isOlder(a: string, b: string): boolean {
  const x = numbers(a);
  const y = numbers(b);
  for (let i = 0; i < Math.max(x.length, y.length, 3); i++) {
    const left = x[i] ?? 0;
    const right = y[i] ?? 0;
    if (left !== right) return left < right;
  }
  return false;
}

/** The release page for a version. */
export function releasePage(pin: Pin): string {
  switch (pin.source.kind) {
    case "github":
      return `https://github.com/${pin.source.repo}/releases/tag/${pin.source.tagPrefix}${pin.version}`;
    case "npm":
      return `https://www.npmjs.com/package/${pin.source.name}/v/${pin.version}`;
    default:
      return assertNever(pin.source);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}

/** The version in a release tag such as `bun-v1.4.4` or `v2026.11.14`, or undefined for a tag that is not a version. */
export function versionFromTag(
  tag: string,
  prefix: string,
): string | undefined {
  if (!tag.startsWith(prefix)) return undefined;
  const rest = tag.slice(prefix.length);
  return /^\d+(\.\d+)*$/.test(rest) ? rest : undefined;
}

const isObj = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Ask the registry for the newest release. Anonymous: no token is ever sent. */
export async function latestOf(
  pin: Pin,
  fetcher: Fetcher = fetch,
  timeoutMs = 10_000,
): Promise<Latest> {
  const url =
    pin.source.kind === "github"
      ? `https://api.github.com/repos/${pin.source.repo}/releases/latest`
      : `https://registry.npmjs.org/${pin.source.name}/latest`;
  try {
    const response = await fetcher(url, {
      headers: { accept: "application/json", "user-agent": "workshop-pins" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok)
      return {
        kind: "unknown",
        why: `HTTP ${response.status} from ${new URL(url).host}`,
      };
    const body: unknown = await response.json();
    if (!isObj(body)) return { kind: "unknown", why: "unexpected answer" };
    if (pin.source.kind === "github") {
      const tag = body["tag_name"];
      const version =
        typeof tag === "string"
          ? versionFromTag(tag, pin.source.tagPrefix)
          : undefined;
      return version === undefined
        ? { kind: "unknown", why: "the newest release has no version tag" }
        : { kind: "version", version };
    }
    const version = body["version"];
    return typeof version === "string" && /^\d+(\.\d+)*$/.test(version)
      ? { kind: "version", version }
      : { kind: "unknown", why: "no stable version" };
  } catch (error) {
    return {
      kind: "unknown",
      why: error instanceof Error ? error.message : String(error),
    };
  }
}

export function statusOf(pin: Pin, latest: Latest | undefined): PinStatus {
  const base = {
    name: pin.name,
    pinned: pin.version,
    releases: releasePage(pin),
    bump: `Change ${pin.name} in the source, with ${pin.checksums}; then run the checks.`,
  };
  if (latest === undefined)
    return { ...base, latest: undefined, behind: undefined, error: undefined };
  if (latest.kind === "unknown")
    return { ...base, latest: undefined, behind: undefined, error: latest.why };
  return {
    ...base,
    latest: latest.version,
    behind: isOlder(pin.version, latest.version),
    error: undefined,
  };
}

/** Every pin, with the newest release when `online`. Lookups run together. */
export async function check(
  pins: readonly Pin[],
  options: { readonly online: boolean; readonly fetcher?: Fetcher },
): Promise<PinStatus[]> {
  if (!options.online) return pins.map((pin) => statusOf(pin, undefined));
  const found = await Promise.all(
    pins.map((pin) => latestOf(pin, options.fetcher)),
  );
  return pins.map((pin, index) => statusOf(pin, found[index]));
}
