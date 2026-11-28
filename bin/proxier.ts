#!/usr/bin/env -S bun --no-env-file
/**
 * # proxier: services describe themselves, the reverse proxy follows
 *
 * One file, no dependencies, for Bun (1.4+). Copy it into any project.
 *
 * ## What it is for
 *
 * You run services on a machine (a web app on 3000, an API on 8080). You want a
 * reverse proxy (Traefik, Caddy, nginx or a Cloudflare Tunnel) to publish them
 * under names, without editing the proxy's configuration each time. proxier
 * inverts that: each service says what it needs, proxier finds the services and
 * writes the proxy's configuration, and the owner's policy decides what is
 * allowed.
 *
 * ## The convention
 *
 * A service that serves these documents under `/.service/` is picked up by
 * anything that follows the convention, with no registration:
 *
 *     /.service/index.json        optional: { version: 1, name?, documents: ["traefik", "health"] }
 *     /.service/traefik.ts.json   what a reverse proxy needs (hosts, paths, scheme, ...)
 *     /.service/traefik.ts        the same document as typed TypeScript source (for people)
 *     /.service/health.ts.json    how to check the service (path, interval, expected status)
 *     /.service/health.ts
 *
 * A `.ts` document is code the service runs in its own process, so it can
 * compute its values from the environment; `serviceDocs` below serves both
 * forms. proxier reads only the `.json` and never executes anything it
 * fetches. Every name in the convention (prefix, document names, suffixes) is a
 * setting.
 *
 * ## The service side (add it to your app)
 *
 *     import { serviceDocs } from "./proxier.ts";
 *     const docs = serviceDocs({
 *       traefik: { name: "api", hosts: ["api.example.org"] },
 *       sources: { traefik: import.meta.path },
 *     });
 *     Bun.serve({ fetch: (req) => docs(req) ?? myApp(req) });
 *
 * `bun proxier.ts schema traefik|health|index` prints the JSON Schema of each
 * document, for editors and for other languages.
 *
 * ## The proxy side (run it where the proxy is)
 *
 *     bun proxier.ts status          what was found, what was refused, and why
 *     bun proxier.ts sweep           print the configuration for the target proxy
 *     bun proxier.ts health          check every service with its health document (exit 1 if one fails)
 *     bun proxier.ts serve           serve it as a Traefik HTTP provider (loopback unless a bearer token is set)
 *     bun proxier.ts write <dir>     write it as files into <dir> (a file provider)
 *     bun proxier.ts config          print the settings in effect
 *
 * Three parts do the work:
 *   1. serviceDocs()   the service side: a request handler for the documents
 *   2. sweep()         discovery: listening sockets (and declared services) are
 *                      probed with one GET each, the documents decoded and the
 *                      owner's policy applied (domains, middlewares, entry points)
 *   3. serve()/write() a Traefik HTTP provider endpoint, or file-provider output
 *
 * ## Targets
 *
 * The `target` setting chooses what to emit: `traefik` (dynamic YAML, or the
 * HTTP provider), `caddy` (JSON), `nginx` (an include file) or `tunnel`
 * (a Cloudflare Tunnel ingress list). The output is checked against the real
 * programs in CI (`tools/e2e/real.ts`, `.github/workflows/real.yml`).
 *
 * ## Settings
 *
 * Every setting is a flag (`--listen 127.0.0.1:8199`) or an environment
 * variable (`PROXIER_LISTEN`), or a key in a `--config <file>` (JSON, or a `.ts`
 * file with a default export): `prefix`, `traefikDoc`, `healthDoc`, `indexDoc`,
 * `suffix`, `listen`, `providerPath`, `pollSeconds`, `probeTimeoutMs`,
 * `maxBytes`, `domains`, `entryPoints`, `defaultEntryPoints`, `certResolver`,
 * `backendHost`, `backendTransport`, `target`, `approvedMiddlewares`,
 * `ignorePorts`, `onlyUsers`, `tokenEnv` and `declared`. `bun proxier.ts
 * config` prints them all with their values. Nothing is read from a file you
 * did not name.
 *
 * ## The owner's policy
 *
 * A service may ask; the owner decides. Hosts outside `domains` are refused,
 * as are middlewares not in `approvedMiddlewares` and entry points not in
 * `entryPoints`. Well-known service ports (ssh, mail, databases) are never
 * probed (`ignorePorts`), and `onlyUsers` limits discovery to sockets owned by
 * given users.
 *
 * ## Rules it keeps
 *
 * It never executes fetched code, never changes the backend address or TLS
 * verification on a document's say-so, refuses anything the owner did not
 * approve, leaves out both sides of a name or route collision, serves only the
 * last good configuration, and binds to loopback unless told otherwise. It
 * does not touch a firewall and never writes into Traefik's own configuration.
 *
 * ## Tests
 *
 * `bun test bin` runs the parsers, the policy, live services, the provider and
 * the CLI. `bun tools/e2e/real.ts <traefik|caddy|nginx>` runs the output through
 * the real program.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

export const proxierVersion = "1.0.0";

// ---------------------------------------------------------------------------
// Results and decoding. External data is `unknown` until a decoder says what it is.
// ---------------------------------------------------------------------------

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

const succeed = <T>(value: T): Result<T> => ({ ok: true, value });
const failure = (error: string): Result<never> => ({ ok: false, error });

type Obj = Readonly<Record<string, unknown>>;
const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}

/** Reads typed fields from an object and remembers the first thing wrong. */
class Reader {
  error: string | undefined;
  private readonly object: Obj;
  private readonly at: string;
  constructor(object: Obj, at: string) {
    this.object = object;
    this.at = at;
  }
  private bad(key: string, rule: string): void {
    this.error ??= `${this.at}${key}: ${rule}`;
  }
  has(key: string): boolean {
    return this.object[key] !== undefined;
  }
  text(key: string, accept: RegExp, rule: string): string {
    const value = this.object[key];
    if (typeof value === "string" && accept.test(value)) return value;
    this.bad(key, rule);
    return "";
  }
  optText(key: string, accept: RegExp, rule: string): string | undefined {
    return this.has(key) ? this.text(key, accept, rule) : undefined;
  }
  list(key: string, accept: RegExp, rule: string): readonly string[] {
    const value = this.object[key];
    if (value === undefined) return [];
    if (
      Array.isArray(value) &&
      value.every((v) => typeof v === "string" && accept.test(v))
    )
      return value.filter((v): v is string => typeof v === "string");
    this.bad(key, `must be a list where each item ${rule}`);
    return [];
  }
  flag(key: string): boolean | undefined {
    const value = this.object[key];
    if (value === undefined) return undefined;
    if (typeof value === "boolean") return value;
    this.bad(key, "must be true or false");
    return undefined;
  }
  int(key: string, min: number, max: number): number | undefined {
    const value = this.object[key];
    if (value === undefined) return undefined;
    if (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= min &&
      value <= max
    )
      return value;
    this.bad(key, `must be a whole number from ${min} to ${max}`);
    return undefined;
  }
  oneOf<T extends string>(key: string, options: readonly T[], fallback: T): T {
    const value = this.object[key];
    if (value === undefined) return fallback;
    const found = options.find((option) => option === value);
    if (found !== undefined) return found;
    this.bad(key, `must be one of ${options.join(", ")}`);
    return fallback;
  }
  version(): void {
    const value = this.object["version"];
    if (value !== 1) this.bad("version", "must be 1");
  }
  done<T>(value: T): Result<T> {
    return this.error === undefined ? succeed(value) : failure(this.error);
  }
}

const hostPattern =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const pathPattern = /^\/[A-Za-z0-9._~/%-]*$/;
const namePattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const tokenPattern = /^[A-Za-z0-9._@-]{1,100}$/;
const durationPattern = /^[0-9]{1,4}(ms|s|m)$/;

// ---------------------------------------------------------------------------
// The documents
// ---------------------------------------------------------------------------

export const targets = ["traefik", "caddy", "nginx", "tunnel"] as const;
export type Target = (typeof targets)[number];

export const schemes = ["http", "https", "h2c"] as const;
export type Scheme = (typeof schemes)[number];

/** What a service says the reverse proxy needs. */
export interface TraefikDoc {
  readonly version: 1;
  readonly name: string;
  readonly hosts: readonly string[];
  readonly paths: readonly string[];
  readonly scheme: Scheme;
  readonly stripPrefix: boolean;
  readonly middlewares: readonly string[];
  readonly entryPoints: readonly string[];
  readonly tls: boolean | undefined;
  readonly priority: number | undefined;
}

/** How to tell the service is well. */
export interface HealthDoc {
  readonly version: 1;
  readonly path: string;
  readonly interval: string;
  readonly timeout: string;
  readonly expect: number | undefined;
  readonly method: "GET" | "HEAD";
}

export interface IndexDoc {
  readonly version: 1;
  readonly name: string | undefined;
  readonly documents: readonly string[];
}

/** What an author writes; `version` and the defaults are filled in. */
export interface TraefikInput {
  readonly name: string;
  readonly hosts?: readonly string[];
  readonly paths?: readonly string[];
  readonly scheme?: Scheme;
  readonly stripPrefix?: boolean;
  readonly middlewares?: readonly string[];
  readonly entryPoints?: readonly string[];
  readonly tls?: boolean;
  readonly priority?: number;
}
export interface HealthInput {
  readonly path: string;
  readonly interval?: string;
  readonly timeout?: string;
  readonly expect?: number;
  readonly method?: "GET" | "HEAD";
}

/** For `traefik.ts` files: checks the shape as you type, returns it unchanged. */
export const defineTraefik = (input: TraefikInput): TraefikInput => input;
export const defineHealth = (input: HealthInput): HealthInput => input;

export function decodeTraefik(raw: unknown): Result<TraefikDoc> {
  if (!isObj(raw)) return failure("traefik document must be a JSON object");
  const r = new Reader(raw, "");
  r.version();
  const doc: TraefikDoc = {
    version: 1,
    name: r.text(
      "name",
      namePattern,
      "must be lower-case letters, digits and dashes",
    ),
    hosts: r.list("hosts", hostPattern, "is a plain lower-case host name"),
    paths: r.list(
      "paths",
      pathPattern,
      "starts with / and has no quotes or spaces",
    ),
    scheme: r.oneOf("scheme", schemes, "http"),
    stripPrefix: r.flag("stripPrefix") ?? false,
    middlewares: r.list("middlewares", tokenPattern, "is a middleware name"),
    entryPoints: r.list("entryPoints", tokenPattern, "is an entry point name"),
    tls: r.flag("tls"),
    priority: r.int("priority", 0, 1_000_000),
  };
  return r.done(doc);
}

export function decodeHealth(raw: unknown): Result<HealthDoc> {
  if (!isObj(raw)) return failure("health document must be a JSON object");
  const r = new Reader(raw, "");
  r.version();
  const doc: HealthDoc = {
    version: 1,
    path: r.text(
      "path",
      pathPattern,
      "starts with / and has no quotes or spaces",
    ),
    interval:
      r.optText("interval", durationPattern, "looks like 10s, 500ms or 1m") ??
      "10s",
    timeout:
      r.optText("timeout", durationPattern, "looks like 3s, 500ms or 1m") ??
      "3s",
    expect: r.int("expect", 100, 599),
    method: r.oneOf("method", ["GET", "HEAD"] as const, "GET"),
  };
  return r.done(doc);
}

export function decodeIndex(raw: unknown): Result<IndexDoc> {
  if (!isObj(raw)) return failure("index document must be a JSON object");
  const r = new Reader(raw, "");
  r.version();
  const doc: IndexDoc = {
    version: 1,
    name: r.optText(
      "name",
      namePattern,
      "must be lower-case letters, digits and dashes",
    ),
    documents: r.list(
      "documents",
      /^[a-z0-9][a-z0-9-]*$/,
      "is a document name",
    ),
  };
  return r.done(doc);
}

/** The JSON form of a document an author wrote. */
export function traefikJson(input: TraefikInput): Result<TraefikDoc> {
  return decodeTraefik({ version: 1, ...input });
}
export function healthJson(input: HealthInput): Result<HealthDoc> {
  return decodeHealth({ version: 1, ...input });
}

// ---------------------------------------------------------------------------
// Settings: every name, address and limit is configurable
// ---------------------------------------------------------------------------

export interface Declared {
  readonly host: string;
  readonly port: number;
  readonly traefik: TraefikDoc;
  readonly health: HealthDoc | undefined;
}

export interface Settings {
  /** Where the documents live on a service. */
  readonly prefix: string;
  readonly traefikDoc: string;
  readonly healthDoc: string;
  readonly indexDoc: string;
  /** Appended to a document name to get its JSON form; the source form is `.ts`. */
  readonly suffix: string;
  /** Where the provider endpoint listens. */
  readonly listen: string;
  readonly providerPath: string;
  readonly pollSeconds: number;
  readonly probeTimeoutMs: number;
  readonly maxBytes: number;
  /** Hosts a service may claim; empty means any. */
  readonly domains: readonly string[];
  /** Entry points a service may ask for; empty means any. */
  readonly entryPoints: readonly string[];
  /** Entry points for a service that names none; empty leaves Traefik's default. */
  readonly defaultEntryPoints: readonly string[];
  readonly certResolver: string | undefined;
  /** Host Traefik reaches services on; unset means the address the service listens on. */
  readonly backendHost: string | undefined;
  /** Name of a serversTransport (defined elsewhere) for https backends. */
  readonly backendTransport: string | undefined;
  /** What `sweep` prints and `write` writes: Traefik (default), Caddy, nginx or a Cloudflare Tunnel's ingress. */
  readonly target: Target;
  readonly approvedMiddlewares: readonly string[];
  readonly ignorePorts: readonly number[];
  /** Only sockets owned by these users (names, or uids on Linux); empty means any. */
  readonly onlyUsers: readonly string[];
  /** Name of the environment variable that holds the provider's bearer token. */
  readonly tokenEnv: string | undefined;
  readonly declared: readonly Declared[];
}

export const defaultSettings: Settings = {
  prefix: "/.service",
  traefikDoc: "traefik",
  healthDoc: "health",
  indexDoc: "index",
  suffix: ".ts.json",
  listen: "127.0.0.1:8199",
  providerPath: "/traefik/dynamic",
  pollSeconds: 10,
  probeTimeoutMs: 1000,
  maxBytes: 16_384,
  domains: [],
  entryPoints: [],
  defaultEntryPoints: [],
  certResolver: undefined,
  backendHost: undefined,
  backendTransport: undefined,
  target: "traefik",
  approvedMiddlewares: [],
  ignorePorts: [
    22, 25, 53, 110, 143, 389, 445, 587, 993, 995, 1433, 3306, 5432, 6379,
    11211, 27017,
  ],
  onlyUsers: [],
  tokenEnv: undefined,
  declared: [],
};

type Kind = "text" | "number" | "list" | "numbers" | "json";
/** Every setting, how it is written in a flag or an environment variable. */
export const settingKinds: Readonly<Record<keyof Settings, Kind>> = {
  prefix: "text",
  traefikDoc: "text",
  healthDoc: "text",
  indexDoc: "text",
  suffix: "text",
  listen: "text",
  providerPath: "text",
  pollSeconds: "number",
  probeTimeoutMs: "number",
  maxBytes: "number",
  domains: "list",
  entryPoints: "list",
  defaultEntryPoints: "list",
  certResolver: "text",
  backendHost: "text",
  backendTransport: "text",
  target: "text",
  approvedMiddlewares: "list",
  ignorePorts: "numbers",
  onlyUsers: "list",
  tokenEnv: "text",
  declared: "json",
};
const settingKeys = Object.keys(settingKinds);

const kebab = (key: string): string =>
  key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const envName = (key: string): string =>
  `PROXIER_${key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`;

/** Text from a flag or an environment variable, as the raw value its setting expects. */
function coerce(kind: Kind, text: string): unknown {
  switch (kind) {
    case "text":
      return text;
    case "number":
      return Number(text);
    case "list":
      return text
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s !== "");
    case "numbers":
      return text
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => !Number.isNaN(n));
    case "json":
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    default:
      return assertNever(kind);
  }
}

export function rawFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): Obj {
  const out: Record<string, unknown> = {};
  for (const [key, kind] of Object.entries(settingKinds)) {
    const value = env[envName(key)];
    if (value !== undefined && value !== "") out[key] = coerce(kind, value);
  }
  return out;
}

const listenPattern = /^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):[0-9]{1,5}$/;

function decodeDeclared(raw: unknown, at: string): Result<readonly Declared[]> {
  if (!Array.isArray(raw)) return failure(`${at}: must be a list`);
  const out: Declared[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!isObj(entry)) return failure(`${at}[${index}]: must be an object`);
    const r = new Reader(entry, `${at}[${index}].`);
    const port = r.int("port", 1, 65535);
    const host =
      r.optText("host", /^[A-Za-z0-9.:-]+$/, "is a host name or address") ??
      "127.0.0.1";
    const traefik = decodeTraefik(entry["traefik"]);
    if (!traefik.ok)
      return failure(`${at}[${index}].traefik: ${traefik.error}`);
    const health =
      entry["health"] === undefined ? undefined : decodeHealth(entry["health"]);
    if (health !== undefined && !health.ok)
      return failure(`${at}[${index}].health: ${health.error}`);
    const done = r.done(true);
    if (!done.ok) return done;
    if (port === undefined) return failure(`${at}[${index}].port: is required`);
    out.push({
      host,
      port,
      traefik: traefik.value,
      health: health?.ok ? health.value : undefined,
    });
  }
  return succeed(out);
}

/** Layers a raw (decoded from JSON, flags or the environment) object over a base. */
export function decodeSettings(raw: unknown, base: Settings): Result<Settings> {
  if (!isObj(raw)) return failure("settings must be an object");
  const unknownKey = Object.keys(raw).find((key) => !settingKeys.includes(key));
  if (unknownKey !== undefined)
    return failure(`${unknownKey}: is not a setting`);
  const r = new Reader(raw, "");
  const path = /^\/[.A-Za-z0-9_-]+(\/[.A-Za-z0-9_-]+)*$/;
  const word = /^[A-Za-z0-9._-]{1,64}$/;
  const next: Settings = {
    prefix:
      r.optText("prefix", path, "starts with / (like /.service)") ??
      base.prefix,
    traefikDoc:
      r.optText("traefikDoc", word, "is a document name") ?? base.traefikDoc,
    healthDoc:
      r.optText("healthDoc", word, "is a document name") ?? base.healthDoc,
    indexDoc:
      r.optText("indexDoc", word, "is a document name") ?? base.indexDoc,
    suffix:
      r.optText("suffix", /^\.[a-z.]{1,16}$/, "looks like .ts.json") ??
      base.suffix,
    listen:
      r.optText("listen", listenPattern, "looks like 127.0.0.1:8199") ??
      base.listen,
    providerPath:
      r.optText("providerPath", path, "starts with /") ?? base.providerPath,
    pollSeconds: r.int("pollSeconds", 1, 86_400) ?? base.pollSeconds,
    probeTimeoutMs: r.int("probeTimeoutMs", 10, 60_000) ?? base.probeTimeoutMs,
    maxBytes: r.int("maxBytes", 256, 4_194_304) ?? base.maxBytes,
    domains:
      raw["domains"] === undefined
        ? base.domains
        : r.list("domains", hostPattern, "is a plain host name"),
    entryPoints:
      raw["entryPoints"] === undefined
        ? base.entryPoints
        : r.list("entryPoints", tokenPattern, "is an entry point name"),
    defaultEntryPoints:
      raw["defaultEntryPoints"] === undefined
        ? base.defaultEntryPoints
        : r.list("defaultEntryPoints", tokenPattern, "is an entry point name"),
    certResolver:
      r.optText("certResolver", tokenPattern, "is a resolver name") ??
      base.certResolver,
    backendHost:
      r.optText(
        "backendHost",
        /^[A-Za-z0-9.:-]+$/,
        "is a host name or address",
      ) ?? base.backendHost,
    backendTransport:
      r.optText(
        "backendTransport",
        tokenPattern,
        "is a serversTransport name",
      ) ?? base.backendTransport,
    target: r.oneOf("target", targets, base.target),
    approvedMiddlewares:
      raw["approvedMiddlewares"] === undefined
        ? base.approvedMiddlewares
        : r.list("approvedMiddlewares", tokenPattern, "is a middleware name"),
    ignorePorts: base.ignorePorts,
    onlyUsers:
      raw["onlyUsers"] === undefined
        ? base.onlyUsers
        : r.list(
            "onlyUsers",
            /^[A-Za-z0-9._-]{1,64}$/,
            "is a user name or uid",
          ),
    tokenEnv:
      r.optText(
        "tokenEnv",
        /^[A-Za-z_][A-Za-z0-9_]{0,63}$/,
        "is an environment variable name",
      ) ?? base.tokenEnv,
    declared: base.declared,
  };
  const ports = raw["ignorePorts"];
  let ignorePorts = next.ignorePorts;
  if (ports !== undefined) {
    if (
      Array.isArray(ports) &&
      ports.every(
        (p) =>
          typeof p === "number" && Number.isInteger(p) && p > 0 && p < 65536,
      )
    )
      ignorePorts = ports.filter((p): p is number => typeof p === "number");
    else return failure("ignorePorts: must be a list of ports");
  }
  let declared = next.declared;
  if (raw["declared"] !== undefined) {
    const d = decodeDeclared(raw["declared"], "declared");
    if (!d.ok) return d;
    declared = d.value;
  }
  const done = r.done({ ...next, ignorePorts, declared });
  if (!done.ok) return done;
  const [, port] = splitListen(done.value.listen);
  if (port === undefined || port > 65535)
    return failure("listen: port is out of range");
  return done;
}

export function splitListen(
  listen: string,
): readonly [string, number | undefined] {
  const at = listen.lastIndexOf(":");
  const host = listen.slice(0, at).replace(/^\[|\]$/g, "");
  const port = Number(listen.slice(at + 1));
  return [host, Number.isInteger(port) ? port : undefined];
}

export const isLoopbackHost = (host: string): boolean =>
  host === "localhost" || host === "::1" || /^127\./.test(host);

/** Settings from defaults, then a config file (JSON or a .ts default export), the environment, then flags. */
export async function loadSettings(options: {
  readonly config: string | undefined;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly flags: Obj;
}): Promise<Result<Settings>> {
  let settings = defaultSettings;
  const layers: unknown[] = [];
  if (options.config !== undefined) {
    const file = resolve(options.config);
    if (!existsSync(file)) return failure(`${options.config}: no such file`);
    try {
      if (file.endsWith(".json"))
        layers.push(JSON.parse(readFileSync(file, "utf8")));
      else {
        const loaded: unknown = await import(file);
        layers.push(isObj(loaded) ? loaded["default"] : undefined);
      }
    } catch (error) {
      return failure(
        `${options.config}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  layers.push(rawFromEnv(options.env), options.flags);
  for (const layer of layers) {
    const decoded = decodeSettings(layer, settings);
    if (!decoded.ok) return decoded;
    settings = decoded.value;
  }
  return succeed(settings);
}

// ---------------------------------------------------------------------------
// The service side
// ---------------------------------------------------------------------------

export interface ServiceDocsOptions {
  /** The traefik document, or a function that computes it (called per request). */
  readonly traefik?: TraefikInput | (() => TraefikInput);
  readonly health?: HealthInput | (() => HealthInput);
  /** Source files to serve as `<prefix>/<name>.ts`, by document name (use `import.meta.path`). */
  readonly sources?: Readonly<Record<string, string>>;
  readonly name?: string;
  readonly settings?: Partial<
    Pick<
      Settings,
      "prefix" | "traefikDoc" | "healthDoc" | "indexDoc" | "suffix"
    >
  >;
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(`${JSON.stringify(body, null, 2)}\n`, {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });

/**
 * A handler for the documents. Use it first in your fetch handler:
 *
 *   const docs = serviceDocs({ traefik: { name: "api", hosts: ["api.example.org"] }, sources: { traefik: import.meta.path } });
 *   Bun.serve({ fetch: (req) => docs(req) ?? myApp(req) });
 */
export function serviceDocs(
  options: ServiceDocsOptions,
): (request: Request) => Response | undefined {
  const s = { ...defaultSettings, ...options.settings };
  const traefikInput = (): TraefikInput | undefined =>
    typeof options.traefik === "function" ? options.traefik() : options.traefik;
  const healthInput = (): HealthInput | undefined =>
    typeof options.health === "function" ? options.health() : options.health;
  const names = [
    ...(options.traefik !== undefined ? [s.traefikDoc] : []),
    ...(options.health !== undefined ? [s.healthDoc] : []),
  ];
  return (request) => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${s.prefix}/`)) return undefined;
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response("method not allowed\n", { status: 405 });
    const rest = url.pathname.slice(s.prefix.length + 1);
    if (rest === `${s.indexDoc}${s.suffix}`)
      return jsonResponse({
        version: 1,
        ...(options.name === undefined ? {} : { name: options.name }),
        documents: names,
      });
    const traefik = traefikInput();
    if (traefik !== undefined && rest === `${s.traefikDoc}${s.suffix}`) {
      const doc = traefikJson(traefik);
      return doc.ok
        ? jsonResponse(doc.value)
        : jsonResponse({ error: doc.error }, 500);
    }
    const health = healthInput();
    if (health !== undefined && rest === `${s.healthDoc}${s.suffix}`) {
      const doc = healthJson(health);
      return doc.ok
        ? jsonResponse(doc.value)
        : jsonResponse({ error: doc.error }, 500);
    }
    for (const [name, file] of Object.entries(options.sources ?? {}))
      if (rest === `${name}.ts` && existsSync(file))
        return new Response(readFileSync(file, "utf8"), {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "no-store",
          },
        });
    return new Response("not found\n", { status: 404 });
  };
}

// ---------------------------------------------------------------------------
// Discovery: what is listening
// ---------------------------------------------------------------------------

export interface Listener {
  readonly address: string;
  readonly port: number;
  readonly user: string | undefined;
  readonly process: string | undefined;
}

const cleanAddress = (text: string): string =>
  text.replace(/^\[|\]$/g, "").replace(/%[A-Za-z0-9_.-]+$/, "");

/** `ss -ltnHpe` (Linux). */
export function parseSs(output: string): Listener[] {
  const out: Listener[] = [];
  for (const line of output.split("\n")) {
    const m = /^LISTEN\s+\d+\s+\d+\s+(\S+):(\d+)\s+\S+(.*)$/.exec(line.trim());
    if (m?.[1] === undefined || m[2] === undefined) continue;
    const rest = m[3] ?? "";
    out.push({
      address: cleanAddress(m[1]),
      port: Number(m[2]),
      user: /\buid:(\d+)/.exec(rest)?.[1],
      process: /users:\(\("([^"]+)"/.exec(rest)?.[1],
    });
  }
  return out;
}

/** `/proc/net/tcp` or `/proc/net/tcp6` (Linux, when `ss` is missing). */
export function parseProcNet(text: string): Listener[] {
  const out: Listener[] = [];
  for (const line of text.split("\n").slice(1)) {
    const f = line.trim().split(/\s+/);
    const local = f[1];
    if (local === undefined || f[3] !== "0A") continue;
    const [hex, port] = local.split(":");
    if (hex === undefined || port === undefined) continue;
    let address = "::";
    if (hex.length === 8) {
      const bytes = hex.match(/../g) ?? [];
      address = [...bytes]
        .reverse()
        .map((b) => parseInt(b, 16))
        .join(".");
    } else if (hex === "00000000000000000000000001000000") address = "::1";
    out.push({
      address,
      port: parseInt(port, 16),
      user: f[7],
      process: undefined,
    });
  }
  return out;
}

/** `lsof -nP -iTCP -sTCP:LISTEN` (macOS, other Unix). */
export function parseLsof(output: string): Listener[] {
  const out: Listener[] = [];
  for (const line of output.split("\n")) {
    const m =
      /^(\S+)\s+\d+\s+(\S+)\s+\S+\s+IPv[46]\s+\S+\s+\S+\s+TCP\s+(\S+):(\d+)\s+\(LISTEN\)/.exec(
        line,
      );
    if (m?.[1] === undefined || m[3] === undefined || m[4] === undefined)
      continue;
    out.push({
      address: m[3] === "*" ? "0.0.0.0" : cleanAddress(m[3]),
      port: Number(m[4]),
      user: m[2],
      process: m[1].replaceAll("\\x20", " "),
    });
  }
  return out;
}

/** `Get-NetTCPConnection -State Listen | ConvertTo-Json` (Windows). */
export function parsePowerShell(output: string): Result<Listener[]> {
  const text = output.trim();
  if (text === "") return succeed([]);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return failure("could not read the listening ports from PowerShell");
  }
  const rows = Array.isArray(raw) ? raw : [raw];
  const out: Listener[] = [];
  for (const row of rows) {
    if (!isObj(row)) continue;
    const address = row["LocalAddress"];
    const port = row["LocalPort"];
    if (typeof address === "string" && typeof port === "number")
      out.push({
        address: cleanAddress(address),
        port,
        user: undefined,
        process: undefined,
      });
  }
  return succeed(out);
}

async function capture(
  command: readonly string[],
  timeoutMs = process.platform === "win32" ? 45_000 : 8000,
): Promise<Result<string>> {
  try {
    const child = Bun.spawn([...command], {
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    const text = await new Response(child.stdout).text();
    const code = await child.exited;
    clearTimeout(timer);
    return code === 0
      ? succeed(text)
      : failure(`${command[0] ?? "command"} exited with ${code}`);
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }
}

/** What is listening on TCP here, by the platform's own tool. */
export async function discoverListeners(
  platform: string = process.platform,
): Promise<Result<Listener[]>> {
  if (platform === "win32") {
    const out = await capture([
      "powershell.exe",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort | ConvertTo-Json -Compress",
    ]);
    return out.ok ? parsePowerShell(out.value) : out;
  }
  if (platform === "linux") {
    const ss = await capture(["ss", "-ltnHpe"]);
    if (ss.ok) return succeed(parseSs(ss.value));
    const found: Listener[] = [];
    for (const file of ["/proc/net/tcp", "/proc/net/tcp6"])
      if (existsSync(file))
        found.push(...parseProcNet(readFileSync(file, "utf8")));
    return found.length > 0
      ? succeed(found)
      : failure("ss is missing and /proc/net/tcp is empty");
  }
  const lsof = await capture(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"]);
  return lsof.ok ? succeed(parseLsof(lsof.value)) : lsof;
}

// ---------------------------------------------------------------------------
// Discovery: ask each candidate
// ---------------------------------------------------------------------------

export interface Candidate {
  readonly source: "listening" | "declared";
  /** Where proxier connects: the address the service listens on (0.0.0.0 and :: become loopback). */
  readonly address: string;
  readonly port: number;
  readonly user: string | undefined;
  readonly process: string | undefined;
}

const connectAddress = (address: string): string =>
  address === "0.0.0.0" || address === "::" || address === "*"
    ? "127.0.0.1"
    : address;

export const urlHost = (host: string): string =>
  host.includes(":") ? `[${host}]` : host;

export function candidatesFrom(
  listeners: readonly Listener[],
  settings: Settings,
  skipPorts: readonly number[],
): Candidate[] {
  const seen = new Set<number>();
  const out: Candidate[] = [];
  for (const l of listeners) {
    if (
      settings.ignorePorts.includes(l.port) ||
      skipPorts.includes(l.port) ||
      seen.has(l.port)
    )
      continue;
    seen.add(l.port);
    out.push({
      source: "listening",
      address: connectAddress(l.address),
      port: l.port,
      user: l.user,
      process: l.process,
    });
  }
  return out.sort((a, b) => a.port - b.port);
}

type Fetched =
  | { readonly kind: "found"; readonly body: unknown }
  | { readonly kind: "absent" }
  | { readonly kind: "error"; readonly why: string };

async function fetchDoc(url: string, settings: Settings): Promise<Fetched> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(settings.probeTimeoutMs),
      headers: { accept: "application/json" },
    });
  } catch {
    return { kind: "absent" };
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    return { kind: "absent" };
  }
  if (
    !(response.headers.get("content-type") ?? "").toLowerCase().includes("json")
  ) {
    // A page that answers every path (a web app) is not a service; it is not an error either.
    await response.body?.cancel();
    return { kind: "absent" };
  }
  const reader = response.body?.getReader();
  if (reader === undefined)
    return { kind: "error", why: "the document is empty" };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > settings.maxBytes) {
      await reader.cancel();
      return {
        kind: "error",
        why: `the document is larger than ${settings.maxBytes} bytes`,
      };
    }
    chunks.push(part.value);
  }
  try {
    return {
      kind: "found",
      body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
    };
  } catch {
    return { kind: "error", why: "the document is not valid JSON" };
  }
}

export interface Found {
  readonly candidate: Candidate;
  readonly traefik: TraefikDoc;
  readonly health: HealthDoc | undefined;
}

export interface Refusal {
  readonly subject: string;
  readonly reason: string;
}

const label = (c: Candidate): string =>
  `${urlHost(c.address)}:${c.port}${c.process === undefined ? "" : ` (${c.process})`}`;

export type Probe =
  | { readonly kind: "service"; readonly found: Found }
  | { readonly kind: "plain" }
  | { readonly kind: "refused"; readonly refusal: Refusal };

/** One candidate: does it serve the convention? */
export async function probe(
  candidate: Candidate,
  settings: Settings,
): Promise<Probe> {
  const base = `http://${urlHost(candidate.address)}:${candidate.port}${settings.prefix}`;
  const subject = label(candidate);
  const index = await fetchDoc(
    `${base}/${settings.indexDoc}${settings.suffix}`,
    settings,
  );
  let wanted: readonly string[] | undefined;
  if (index.kind === "found") {
    const decoded = decodeIndex(index.body);
    if (!decoded.ok)
      return {
        kind: "refused",
        refusal: { subject, reason: `index: ${decoded.error}` },
      };
    wanted = decoded.value.documents;
  } else if (index.kind === "error")
    return {
      kind: "refused",
      refusal: { subject, reason: `index: ${index.why}` },
    };
  if (wanted !== undefined && !wanted.includes(settings.traefikDoc))
    return { kind: "plain" };
  const traefik = await fetchDoc(
    `${base}/${settings.traefikDoc}${settings.suffix}`,
    settings,
  );
  if (traefik.kind === "absent") return { kind: "plain" };
  if (traefik.kind === "error")
    return {
      kind: "refused",
      refusal: { subject, reason: `${settings.traefikDoc}: ${traefik.why}` },
    };
  const doc = decodeTraefik(traefik.body);
  if (!doc.ok)
    return {
      kind: "refused",
      refusal: { subject, reason: `${settings.traefikDoc}: ${doc.error}` },
    };
  let health: HealthDoc | undefined;
  if (wanted === undefined || wanted.includes(settings.healthDoc)) {
    const fetched = await fetchDoc(
      `${base}/${settings.healthDoc}${settings.suffix}`,
      settings,
    );
    if (fetched.kind === "error")
      return {
        kind: "refused",
        refusal: { subject, reason: `${settings.healthDoc}: ${fetched.why}` },
      };
    if (fetched.kind === "found") {
      const decoded = decodeHealth(fetched.body);
      if (!decoded.ok)
        return {
          kind: "refused",
          refusal: {
            subject,
            reason: `${settings.healthDoc}: ${decoded.error}`,
          },
        };
      health = decoded.value;
    }
  }
  return { kind: "service", found: { candidate, traefik: doc.value, health } };
}

// ---------------------------------------------------------------------------
// Policy: what the owner allows
// ---------------------------------------------------------------------------

export interface Service {
  readonly name: string;
  readonly candidate: Candidate;
  readonly traefik: TraefikDoc;
  readonly health: HealthDoc | undefined;
  /** Hosts after defaults: the document's, or `<name>.<first domain>`. */
  readonly hosts: readonly string[];
  readonly entryPoints: readonly string[];
}

export interface Sweep {
  readonly services: readonly Service[];
  readonly refusals: readonly Refusal[];
  readonly scanned: number;
}

const inDomain = (host: string, domain: string): boolean =>
  host === domain || host.endsWith(`.${domain}`);

/** One service against the owner's settings: accepted, or why not. */
function admit(f: Found, settings: Settings): Result<Service> {
  const user = f.candidate.user;
  if (
    settings.onlyUsers.length > 0 &&
    f.candidate.source === "listening" &&
    (user === undefined || !settings.onlyUsers.includes(user))
  )
    return failure(
      `owned by ${user ?? "an unknown user"}, who is not in onlyUsers`,
    );
  const first = settings.domains[0];
  const hosts =
    f.traefik.hosts.length > 0 || first === undefined
      ? f.traefik.hosts
      : [`${f.traefik.name}.${first}`];
  if (hosts.length === 0 && f.traefik.paths.length === 0)
    return failure("it names no host or path and domains is not set");
  const outside = hosts.find(
    (host) =>
      settings.domains.length > 0 &&
      !settings.domains.some((d) => inDomain(host, d)),
  );
  if (outside !== undefined)
    return failure(`host ${outside} is outside domains`);
  const middleware = f.traefik.middlewares.find(
    (m) => !settings.approvedMiddlewares.includes(m),
  );
  if (middleware !== undefined)
    return failure(`middleware ${middleware} is not in approvedMiddlewares`);
  const entry = f.traefik.entryPoints.find(
    (e) => settings.entryPoints.length > 0 && !settings.entryPoints.includes(e),
  );
  if (entry !== undefined)
    return failure(`entry point ${entry} is not in entryPoints`);
  return succeed({
    name: f.traefik.name,
    candidate: f.candidate,
    traefik: f.traefik,
    health: f.health,
    hosts,
    entryPoints:
      f.traefik.entryPoints.length > 0
        ? f.traefik.entryPoints
        : settings.defaultEntryPoints,
  });
}

const routeKeys = (service: Service): readonly string[] => {
  const hosts = service.hosts.length > 0 ? service.hosts : ["*"];
  const paths =
    service.traefik.paths.length > 0 ? service.traefik.paths : ["/"];
  return hosts.flatMap((host) => paths.map((path) => `${host}${path}`));
};

/**
 * Applies the owner's policy. A service that breaks it is refused with a
 * reason. Two services with the same name, or the same host and path, are
 * both left out: nothing is chosen for them.
 */
export function applyPolicy(
  found: readonly Found[],
  settings: Settings,
): { services: Service[]; refusals: Refusal[] } {
  const refusals: Refusal[] = [];
  const admitted: Service[] = [];
  for (const f of found) {
    const subject = `${f.traefik.name} at ${label(f.candidate)}`;
    const result = admit(f, settings);
    if (result.ok) admitted.push(result.value);
    else refusals.push({ subject, reason: result.error });
  }
  const owners = new Map<string, number[]>();
  const claim = (key: string, index: number): void => {
    owners.set(key, [...(owners.get(key) ?? []), index]);
  };
  admitted.forEach((service, index) => {
    claim(`name:${service.name}`, index);
    for (const key of routeKeys(service)) claim(`route:${key}`, index);
  });
  const services: Service[] = [];
  admitted.forEach((service, index) => {
    const clash = [
      `name:${service.name}`,
      ...routeKeys(service).map((k) => `route:${k}`),
    ].find((key) => (owners.get(key) ?? []).length > 1);
    if (clash === undefined) services.push(service);
    else
      refusals.push({
        subject: `${service.name} at ${label(service.candidate)}`,
        reason: `${clash.startsWith("name:") ? "its name" : `its route ${clash.slice(6)}`} is claimed by more than one service, so none of them is served (index ${index})`,
      });
  });
  return { services, refusals };
}

// ---------------------------------------------------------------------------
// Traefik's dynamic configuration
// ---------------------------------------------------------------------------

export interface DynamicRouter {
  readonly rule: string;
  readonly service: string;
  readonly entryPoints?: readonly string[];
  readonly middlewares?: readonly string[];
  readonly tls?: { readonly certResolver?: string };
  readonly priority?: number;
}

export interface DynamicService {
  readonly loadBalancer: {
    readonly servers: readonly { readonly url: string }[];
    readonly serversTransport?: string;
    readonly healthCheck?: {
      readonly path: string;
      readonly interval: string;
      readonly timeout: string;
      readonly method: string;
      readonly status?: number;
    };
  };
}

export interface DynamicMiddleware {
  readonly stripPrefix: { readonly prefixes: readonly string[] };
}

export interface Dynamic {
  readonly http: {
    readonly routers: Readonly<Record<string, DynamicRouter>>;
    readonly services: Readonly<Record<string, DynamicService>>;
    /** Left out when empty: Traefik rejects an empty `middlewares` map. */
    readonly middlewares?: Readonly<Record<string, DynamicMiddleware>>;
  };
}

/** Host and path values are validated by the decoders, so no quoting is needed. */
function routerRule(service: Service): string {
  const hosts = service.hosts.map((h) => `Host(\`${h}\`)`);
  const paths = service.traefik.paths.map((p) => `PathPrefix(\`${p}\`)`);
  const any = (parts: readonly string[]): string =>
    parts.length === 1 ? (parts[0] ?? "") : `(${parts.join(" || ")})`;
  if (hosts.length > 0 && paths.length > 0)
    return `${any(hosts)} && ${any(paths)}`;
  return any(hosts.length > 0 ? hosts : paths);
}

export function toDynamic(
  services: readonly Service[],
  settings: Settings,
): Dynamic {
  const routers: [string, DynamicRouter][] = [];
  const backends: [string, DynamicService][] = [];
  const middlewares: [string, DynamicMiddleware][] = [];
  for (const s of services) {
    const strip = `${s.name}-strip`;
    const secure = s.traefik.tls ?? settings.certResolver !== undefined;
    const chain = [
      ...(s.traefik.stripPrefix && s.traefik.paths.length > 0 ? [strip] : []),
      ...s.traefik.middlewares,
    ];
    if (s.traefik.stripPrefix && s.traefik.paths.length > 0)
      middlewares.push([strip, { stripPrefix: { prefixes: s.traefik.paths } }]);
    routers.push([
      s.name,
      {
        rule: routerRule(s),
        service: s.name,
        ...(s.entryPoints.length > 0 ? { entryPoints: s.entryPoints } : {}),
        ...(chain.length > 0 ? { middlewares: chain } : {}),
        ...(secure
          ? {
              tls:
                settings.certResolver === undefined
                  ? {}
                  : { certResolver: settings.certResolver },
            }
          : {}),
        ...(s.traefik.priority === undefined
          ? {}
          : { priority: s.traefik.priority }),
      },
    ]);
    const host = settings.backendHost ?? s.candidate.address;
    const health = s.health;
    backends.push([
      s.name,
      {
        loadBalancer: {
          servers: [
            {
              url: `${s.traefik.scheme}://${urlHost(host)}:${s.candidate.port}`,
            },
          ],
          ...(s.traefik.scheme === "https" &&
          settings.backendTransport !== undefined
            ? { serversTransport: settings.backendTransport }
            : {}),
          ...(health === undefined
            ? {}
            : {
                healthCheck: {
                  path: health.path,
                  interval: health.interval,
                  timeout: health.timeout,
                  method: health.method,
                  ...(health.expect === undefined
                    ? {}
                    : { status: health.expect }),
                },
              }),
        },
      },
    ]);
  }
  return {
    http: {
      routers: Object.fromEntries(routers),
      services: Object.fromEntries(backends),
      ...(middlewares.length > 0
        ? { middlewares: Object.fromEntries(middlewares) }
        : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// JSON Schema: for services written in any language
// ---------------------------------------------------------------------------

const pattern = (
  re: RegExp,
): { readonly type: "string"; readonly pattern: string } => ({
  type: "string",
  pattern: re.source,
});

export const documentNames = ["traefik", "health", "index"] as const;
export type DocumentName = (typeof documentNames)[number];

/** JSON Schema (2020-12) for the three documents, built from the same patterns the decoders use. */
export function documentSchemas(): Readonly<Record<DocumentName, unknown>> {
  const list = (item: unknown): unknown => ({ type: "array", items: item });
  const head = (title: string): Record<string, unknown> => ({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title,
    type: "object",
    additionalProperties: true,
  });
  return {
    traefik: {
      ...head("proxier traefik document"),
      required: ["version", "name"],
      properties: {
        version: { const: 1 },
        name: pattern(namePattern),
        hosts: list(pattern(hostPattern)),
        paths: list(pattern(pathPattern)),
        scheme: { enum: [...schemes] },
        stripPrefix: { type: "boolean" },
        middlewares: list(pattern(tokenPattern)),
        entryPoints: list(pattern(tokenPattern)),
        tls: { type: "boolean" },
        priority: { type: "integer", minimum: 0, maximum: 1_000_000 },
      },
    },
    health: {
      ...head("proxier health document"),
      required: ["version", "path"],
      properties: {
        version: { const: 1 },
        path: pattern(pathPattern),
        interval: pattern(durationPattern),
        timeout: pattern(durationPattern),
        expect: { type: "integer", minimum: 100, maximum: 599 },
        method: { enum: ["GET", "HEAD"] },
      },
    },
    index: {
      ...head("proxier index document"),
      required: ["version"],
      properties: {
        version: { const: 1 },
        name: pattern(namePattern),
        documents: list(pattern(/^[a-z0-9][a-z0-9-]*$/)),
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Other targets: the same services, for other proxies
// ---------------------------------------------------------------------------

const backendOf = (s: Service, settings: Settings): string =>
  `${urlHost(settings.backendHost ?? s.candidate.address)}:${s.candidate.port}`;

/** Caddy's JSON configuration: one HTTP app with a route per service. Merge it with `caddy adapt` or POST it to /load. */
export function toCaddy(
  services: readonly Service[],
  settings: Settings,
): unknown {
  const routes = services.map((s) => {
    const match: Record<string, readonly string[]> = {
      ...(s.hosts.length > 0 ? { host: s.hosts } : {}),
      ...(s.traefik.paths.length > 0
        ? {
            path: s.traefik.paths.flatMap((p) =>
              p.endsWith("/") ? [p, `${p}*`] : [p, `${p}/*`],
            ),
          }
        : {}),
    };
    return {
      "@id": s.name,
      match: [match],
      handle: [
        ...(s.traefik.stripPrefix && s.traefik.paths.length > 0
          ? [
              {
                handler: "rewrite",
                strip_path_prefix: s.traefik.paths[0] ?? "",
              },
            ]
          : []),
        {
          handler: "reverse_proxy",
          upstreams: [{ dial: backendOf(s, settings) }],
          ...(s.traefik.scheme === "https"
            ? { transport: { protocol: "http", tls: {} } }
            : s.traefik.scheme === "h2c"
              ? { transport: { protocol: "http", versions: ["h2c"] } }
              : {}),
        },
      ],
      terminal: true,
    };
  });
  return {
    apps: { http: { servers: { proxier: { listen: [":443"], routes } } } },
  };
}

/** nginx: an upstream and a server block per service. Include it from `http { ... }`. */
export function toNginx(
  services: readonly Service[],
  settings: Settings,
): string {
  const scheme = (s: Service): string =>
    s.traefik.scheme === "https" ? "https" : "http";
  const blocks = services.map((s) => {
    const names = s.hosts.length > 0 ? s.hosts.join(" ") : "_";
    const locations = s.traefik.paths.length > 0 ? s.traefik.paths : ["/"];
    const body = locations
      .map((path) => {
        const prefix = path.endsWith("/") ? path : `${path}/`;
        const strip = s.traefik.stripPrefix && path !== "/";
        return [
          `    location ${strip ? prefix : path} {`,
          `        proxy_pass ${scheme(s)}://${s.name}${strip ? "/" : ""};`,
          "        proxy_set_header Host $host;",
          "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
          "        proxy_http_version 1.1;",
          "        proxy_set_header Upgrade $http_upgrade;",
          '        proxy_set_header Connection "upgrade";',
          "    }",
        ].join("\n");
      })
      .join("\n");
    return [
      `upstream ${s.name} {`,
      `    server ${backendOf(s, settings)};`,
      "}",
      "server {",
      "    listen 80;",
      `    server_name ${names};`,
      body,
      "}",
    ].join("\n");
  });
  // A request for a host nobody approved must not fall through to the first
  // service: nginx serves the first server block when no name matches.
  const refuse = [
    "server {",
    "    listen 80 default_server;",
    "    server_name _;",
    "    return 444;",
    "}",
  ].join("\n");
  return `# Generated by proxier. Do not edit by hand.\n${[refuse, ...blocks].join("\n\n")}\n`;
}

/** cloudflared's `ingress` list (JSON is valid YAML). Services are matched in order; the last rule is the required catch-all. */
export function toTunnel(
  services: readonly Service[],
  settings: Settings,
): unknown {
  const rules = services.flatMap((s) => {
    const paths = s.traefik.paths.length > 0 ? s.traefik.paths : [undefined];
    const hosts = s.hosts.length > 0 ? s.hosts : [undefined];
    return hosts.flatMap((hostname) =>
      paths.map((path) => ({
        ...(hostname === undefined ? {} : { hostname }),
        ...(path === undefined
          ? {}
          : { path: `^${path.replace(/[.]/g, "\\.")}` }),
        service: `${s.traefik.scheme === "https" ? "https" : "http"}://${backendOf(s, settings)}`,
      })),
    );
  });
  return { ingress: [...rules, { service: "http_status:404" }] };
}

// ---------------------------------------------------------------------------
// Sweep
// ---------------------------------------------------------------------------

export interface SweepOptions {
  readonly discover?: () => Promise<Result<Listener[]>>;
  readonly concurrency?: number;
}

export async function sweep(
  settings: Settings,
  options: SweepOptions = {},
): Promise<Result<Sweep>> {
  const listening = await (options.discover ?? (() => discoverListeners()))();
  if (!listening.ok && settings.declared.length === 0) return listening;
  const own = splitListen(settings.listen)[1];
  const declaredPorts = settings.declared.map((d) => d.port);
  const candidates = candidatesFrom(
    listening.ok ? listening.value : [],
    settings,
    own === undefined ? declaredPorts : [own, ...declaredPorts],
  );
  const found: Found[] = settings.declared.map((d) => ({
    candidate: {
      source: "declared",
      address: d.host,
      port: d.port,
      user: undefined,
      process: undefined,
    },
    traefik: d.traefik,
    health: d.health,
  }));
  const refusals: Refusal[] = listening.ok
    ? []
    : [{ subject: "listening sockets", reason: listening.error }];
  const width = options.concurrency ?? 16;
  for (let at = 0; at < candidates.length; at += width) {
    const results = await Promise.all(
      candidates.slice(at, at + width).map((c) => probe(c, settings)),
    );
    for (const result of results)
      switch (result.kind) {
        case "service":
          found.push(result.found);
          break;
        case "plain":
          break;
        case "refused":
          refusals.push(result.refusal);
          break;
        default:
          assertNever(result);
      }
  }
  const policy = applyPolicy(found, settings);
  return succeed({
    services: policy.services.sort((a, b) => a.name.localeCompare(b.name)),
    refusals: [...refusals, ...policy.refusals],
    scanned: candidates.length + settings.declared.length,
  });
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

export interface HealthReport {
  readonly name: string;
  readonly url: string;
  readonly ok: boolean;
  readonly status: number | undefined;
  readonly ms: number;
  readonly error: string | undefined;
}

export function durationMs(text: string): number {
  const m = /^([0-9]+)(ms|s|m)$/.exec(text);
  const n = Number(m?.[1] ?? "3");
  const unit = m?.[2] ?? "s";
  return unit === "ms" ? n : unit === "s" ? n * 1000 : n * 60_000;
}

export async function checkHealth(
  services: readonly Service[],
): Promise<HealthReport[]> {
  const reports = await Promise.all(
    services.map(async (s): Promise<HealthReport> => {
      const health = s.health;
      const base = `http://${urlHost(s.candidate.address)}:${s.candidate.port}`;
      const url = `${base}${health?.path ?? "/"}`;
      const started = Date.now();
      try {
        const response = await fetch(url, {
          method: health?.method ?? "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(durationMs(health?.timeout ?? "3s")),
        });
        await response.body?.cancel();
        const ok =
          health?.expect === undefined
            ? response.status >= 200 && response.status < 400
            : response.status === health.expect;
        return {
          name: s.name,
          url,
          ok,
          status: response.status,
          ms: Date.now() - started,
          error: undefined,
        };
      } catch (error) {
        return {
          name: s.name,
          url,
          ok: false,
          status: undefined,
          ms: Date.now() - started,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }),
  );
  return reports;
}

// ---------------------------------------------------------------------------
// Provider endpoint and file output
// ---------------------------------------------------------------------------

export interface Provider {
  readonly port: number;
  readonly refresh: () => Promise<Result<Sweep>>;
  readonly stop: () => void;
}

export interface ProviderDeps {
  readonly sweep?: (settings: Settings) => Promise<Result<Sweep>>;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

const digest = (text: string): Buffer =>
  createHash("sha256").update(text).digest();

/** Serves Traefik's HTTP provider. Keeps the last good configuration if a sweep fails. */
export function startProvider(
  settings: Settings,
  deps: ProviderDeps = {},
): Result<Provider> {
  const env = deps.env ?? process.env;
  const [host, port] = splitListen(settings.listen);
  if (port === undefined) return failure("listen: port is out of range");
  let token: string | undefined;
  if (settings.tokenEnv !== undefined) {
    token = env[settings.tokenEnv];
    if (token === undefined || token === "")
      return failure(`${settings.tokenEnv} is not set`);
  }
  if (!isLoopbackHost(host) && token === undefined)
    return failure(
      `listening on ${host} needs a bearer token: set tokenEnv, or listen on loopback`,
    );
  const run = deps.sweep ?? ((s: Settings) => sweep(s));
  let last: Sweep | undefined;
  let lastError: string | undefined;
  const refresh = async (): Promise<Result<Sweep>> => {
    const result = await run(settings);
    if (result.ok) {
      last = result.value;
      lastError = undefined;
    } else lastError = result.error;
    return result;
  };
  const authorized = (request: Request): boolean => {
    if (token === undefined) return true;
    const given = (request.headers.get("authorization") ?? "").replace(
      /^Bearer /i,
      "",
    );
    return timingSafeEqual(digest(given), digest(token));
  };
  const server = Bun.serve({
    hostname: host,
    port,
    async fetch(request) {
      if (!authorized(request))
        return new Response("unauthorized\n", { status: 401 });
      if (request.method !== "GET" && request.method !== "HEAD")
        return new Response("method not allowed\n", { status: 405 });
      const path = new URL(request.url).pathname;
      if (
        path !== settings.providerPath &&
        path !== `${settings.providerPath}/status`
      )
        return new Response("not found\n", { status: 404 });
      if (last === undefined) await refresh();
      if (last === undefined)
        return jsonResponse(
          { error: lastError ?? "no sweep has finished yet" },
          503,
        );
      if (path === settings.providerPath)
        return jsonResponse(toDynamic(last.services, settings));
      return jsonResponse(statusOf(last, lastError));
    },
  });
  const timer = setInterval(() => void refresh(), settings.pollSeconds * 1000);
  timer.unref();
  return succeed({
    port: server.port ?? port,
    refresh,
    stop: () => {
      clearInterval(timer);
      void server.stop(true);
    },
  });
}

export const fileProviderName = "proxier.yml";

/** The file `write` creates for a target. */
export function fileNameFor(target: Target): string {
  switch (target) {
    case "traefik":
      return fileProviderName;
    case "caddy":
      return "proxier.caddy.json";
    case "nginx":
      return "proxier.conf";
    case "tunnel":
      return "proxier.cloudflared.yml";
    default:
      return assertNever(target);
  }
}

/** The configuration for a target, as the exact text of the file `write` creates. */
export function renderTarget(
  target: Target,
  services: readonly Service[],
  settings: Settings,
): string {
  switch (target) {
    case "traefik":
      return `${JSON.stringify(toDynamic(services, settings), null, 2)}\n`;
    case "caddy":
      return `${JSON.stringify(toCaddy(services, settings), null, 2)}\n`;
    case "nginx":
      return toNginx(services, settings);
    case "tunnel":
      return `${JSON.stringify(toTunnel(services, settings), null, 2)}\n`;
    default:
      return assertNever(target);
  }
}

/** Writes the configuration for `settings.target` into a directory. Replaces the file only when it changed. */
export function writeFileProvider(
  directory: string,
  result: Sweep,
  settings: Settings,
): Result<{ readonly path: string; readonly changed: boolean }> {
  const path = join(resolve(directory), fileNameFor(settings.target));
  const text = renderTarget(settings.target, result.services, settings);
  try {
    if (existsSync(path) && readFileSync(path, "utf8") === text)
      return succeed({ path, changed: false });
    mkdirSync(resolve(directory), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, text);
    renameSync(temporary, path);
    return succeed({ path, changed: true });
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }
}

export interface StatusDoc {
  readonly services: readonly {
    readonly name: string;
    readonly address: string;
    readonly port: number;
    readonly hosts: readonly string[];
    readonly entryPoints: readonly string[];
    readonly source: "listening" | "declared";
  }[];
  readonly refusals: readonly Refusal[];
  readonly scanned: number;
  readonly error: string | undefined;
}

export function statusOf(
  result: Sweep,
  error: string | undefined = undefined,
): StatusDoc {
  return {
    services: result.services.map((s) => ({
      name: s.name,
      address: s.candidate.address,
      port: s.candidate.port,
      hosts: s.hosts,
      entryPoints: s.entryPoints,
      source: s.candidate.source,
    })),
    refusals: result.refusals,
    scanned: result.scanned,
    error,
  };
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

export const commands = [
  "sweep",
  "status",
  "health",
  "serve",
  "write",
  "config",
  "schema",
  "help",
] as const;
export type Command = (typeof commands)[number];

export interface Io {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

export const usage = `proxier ${proxierVersion}: services describe themselves, the reverse proxy follows.

Usage: proxier <command> [options]

  sweep           print the configuration for --target (traefik, caddy, nginx or tunnel) for what was found
  status          list what was found and what was refused, and why
  health          check each found service with its health document
  serve           serve a Traefik HTTP provider (${defaultSettings.listen}${defaultSettings.providerPath})
  write <dir>     write the configuration for --target (traefik: ${fileProviderName}) into <dir>
  config          print the settings in effect
  schema [name]   print the JSON Schema of a document (traefik, health or index)

Options (each is also PROXIER_<NAME> in the environment, and a key in --config):
  --config <file>   settings as JSON, or a .ts file with a default export
  --json            machine-readable output (status, health)
  --<setting> <v>   any setting, in kebab-case: ${settingKeys.map(kebab).join(", ")}
Lists are comma separated. Exit codes: 0 success, 1 failure, 2 usage error.
`;

const asCommand = (word: string | undefined): Command | undefined =>
  commands.find((c) => c === word);

export async function runCli(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  io: Io,
): Promise<number> {
  const options: Record<string, { type: "string" } | { type: "boolean" }> = {
    config: { type: "string" },
    json: { type: "boolean" },
    help: { type: "boolean" },
    ...Object.fromEntries(
      settingKeys.map((key): [string, { type: "string" }] => [
        kebab(key),
        { type: "string" },
      ]),
    ),
  };
  let parsed: ReturnType<
    typeof parseArgs<{ options: typeof options; allowPositionals: true }>
  >;
  try {
    parsed = parseArgs({ args: [...argv], options, allowPositionals: true });
  } catch (error) {
    io.err(
      `${error instanceof Error ? error.message : String(error)}\n${usage}`,
    );
    return 2;
  }
  const command = asCommand(parsed.positionals[0] ?? "help");
  if (
    command === undefined ||
    command === "help" ||
    parsed.values["help"] === true
  ) {
    (command === undefined ? io.err : io.out)(usage);
    return command === undefined ? 2 : 0;
  }
  const flags: Record<string, unknown> = {};
  for (const [key, kind] of Object.entries(settingKinds)) {
    const value = parsed.values[kebab(key)];
    if (typeof value === "string") flags[key] = coerce(kind, value);
  }
  const configFile = parsed.values["config"];
  const loaded = await loadSettings({
    config: typeof configFile === "string" ? configFile : undefined,
    env,
    flags,
  });
  if (!loaded.ok) {
    io.err(`proxier: ${loaded.error}\n`);
    return 1;
  }
  const settings = loaded.value;
  const json = parsed.values["json"] === true;
  const print = (value: unknown): void =>
    io.out(`${JSON.stringify(value, null, 2)}\n`);
  switch (command) {
    case "config":
      print(settings);
      return 0;
    case "schema": {
      const which = parsed.positionals[1] ?? "traefik";
      const name = documentNames.find((n) => n === which);
      if (name === undefined) {
        io.err(`proxier: schema is one of ${documentNames.join(", ")}\n`);
        return 2;
      }
      print(documentSchemas()[name]);
      return 0;
    }
    case "serve": {
      const started = startProvider(settings, { env });
      if (!started.ok) {
        io.err(`proxier: ${started.error}\n`);
        return 1;
      }
      io.err(
        `proxier: serving ${settings.providerPath} on ${settings.listen}\n`,
      );
      await new Promise<void>((done) => {
        process.once("SIGINT", () => done());
        process.once("SIGTERM", () => done());
      });
      started.value.stop();
      return 0;
    }
    case "sweep":
    case "status":
    case "health":
    case "write": {
      const result = await sweep(settings);
      if (!result.ok) {
        io.err(`proxier: ${result.error}\n`);
        return 1;
      }
      if (command === "sweep") {
        io.out(renderTarget(settings.target, result.value.services, settings));
        return 0;
      }
      if (command === "write") {
        const directory = parsed.positionals[1];
        if (directory === undefined) {
          io.err(`proxier: write needs a directory\n${usage}`);
          return 2;
        }
        const written = writeFileProvider(directory, result.value, settings);
        if (!written.ok) {
          io.err(`proxier: ${written.error}\n`);
          return 1;
        }
        io.out(
          `${written.value.changed ? "wrote" : "unchanged"} ${written.value.path} (${result.value.services.length} services)\n`,
        );
        return 0;
      }
      if (command === "health") {
        const reports = await checkHealth(result.value.services);
        if (json) print(reports);
        else
          for (const r of reports)
            io.out(
              `${r.ok ? "ok  " : "FAIL"} ${r.name} ${r.status ?? r.error ?? ""} ${r.ms}ms\n`,
            );
        return reports.every((r) => r.ok) ? 0 : 1;
      }
      const status = statusOf(result.value);
      if (json) print(status);
      else {
        for (const s of status.services)
          io.out(
            `${s.name}  ${urlHost(s.address)}:${s.port}  ${s.hosts.join(",") || "(path only)"}\n`,
          );
        for (const r of status.refusals)
          io.out(`refused ${r.subject}: ${r.reason}\n`);
        io.out(
          `${status.services.length} served, ${status.refusals.length} refused, ${status.scanned} scanned\n`,
        );
      }
      return 0;
    }
    default:
      return assertNever(command);
  }
}

if (import.meta.main) {
  process.exitCode = await runCli(Bun.argv.slice(2), process.env, {
    out: (text) => void process.stdout.write(text),
    err: (text) => void process.stderr.write(text),
  });
}
