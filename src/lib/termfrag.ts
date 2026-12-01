/**
 * termfrag: the pure parts of finding SSH servers on a LAN and turning them
 * into Windows Terminal profiles.
 *
 * Reading an SSH banner, reading the neighbour table (`ip neigh`, `arp -a`),
 * expanding a CIDR block, reading UniFi's local device list, choosing a role,
 * a colour scheme and an icon for each host, and building the Terminal
 * fragment (a file that adds profiles without touching the user's own
 * `settings.json`). Nothing here touches the disk or the network: the caller
 * runs the commands, makes the connections and hands in text.
 *
 * One file, no imports from workshop.
 */
import { createHash } from "node:crypto";

const assertNever = (value: never): never => {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
};

/** What kind of machine it is, when something told us (UniFi) or the banner did. */
export const deviceKinds = [
  "gateway",
  "switch",
  "access-point",
  "device",
  "server",
] as const;
export type DeviceKind = (typeof deviceKinds)[number];

/** How a candidate address was found. */
export const hostSources = ["neighbor", "subnet", "unifi", "config"] as const;
export type HostSource = (typeof hostSources)[number];

export type Banner = {
  /** The software, such as `OpenSSH_9.2p1` or `dropbear_2022.83`. */
  software: string;
  /** What follows it, such as `Debian-2+deb12u3`. */
  comment: string;
};

export type FoundHost = {
  name: string;
  address: string;
  port: number;
  banner: Banner;
  kind: DeviceKind;
  model: string;
  source: HostSource;
};

/** `SSH-2.0-OpenSSH_9.2p1 Debian-2` reads as software and comment; anything else is not an SSH server. */
export function parseBanner(line: string): Banner | undefined {
  const match = /^SSH-(?:2\.0|1\.99)-(\S+)(?: ([^\r\n]*))?/.exec(line.trim());
  const software = match?.[1];
  if (software === undefined) return undefined;
  return { software, comment: (match?.[2] ?? "").trim() };
}

export const operatingSystems = [
  "ubuntu",
  "debian",
  "raspberry-pi-os",
  "windows",
  "freebsd",
  "dropbear",
  "linux",
] as const;
export type OperatingSystem = (typeof operatingSystems)[number];

/** What the banner says about the operating system. A plain OpenSSH banner is `linux`. */
export function osFromBanner(banner: Banner): OperatingSystem {
  const text = `${banner.software} ${banner.comment}`.toLowerCase();
  if (text.includes("dropbear")) return "dropbear";
  if (text.includes("for_windows") || text.includes("windows"))
    return "windows";
  if (text.includes("raspbian")) return "raspberry-pi-os";
  if (text.includes("ubuntu")) return "ubuntu";
  if (text.includes("freebsd")) return "freebsd";
  if (text.includes("debian")) return "debian";
  return "linux";
}

/** UniFi `features` first, then the model prefix. Anything else is a plain `device`. */
export function deviceKind(
  model: string,
  features: readonly string[] = [],
): DeviceKind {
  if (features.includes("accessPoint")) return "access-point";
  if (features.includes("switching")) return "switch";
  const upper = model.toUpperCase();
  const startsWith = (...prefixes: string[]) =>
    prefixes.some((p) => upper.startsWith(p));
  if (startsWith("UDM", "UCG", "UXG", "USG", "UDR")) return "gateway";
  if (startsWith("USW", "USL", "USM")) return "switch";
  if (startsWith("U6", "U7", "UAP", "UK", "UWB", "E7")) return "access-point";
  return "device";
}

export type Role = "router" | "network" | "server";

/** A gateway is a router; other network gear (or a Dropbear box) is `network`; the rest are servers. */
export function roleOf(host: Pick<FoundHost, "kind" | "banner">): Role {
  switch (host.kind) {
    case "gateway":
      return "router";
    case "switch":
    case "access-point":
    case "device":
      return "network";
    case "server":
      return osFromBanner(host.banner) === "dropbear" ? "network" : "server";
    default:
      return assertNever(host.kind);
  }
}

/** Windows Terminal's built-in colour schemes, one per role. */
export const roleSchemes: Record<Role, string> = {
  router: "Vintage",
  network: "Solarized Dark",
  server: "One Half Dark",
};

const kindIcons: Record<DeviceKind, string | undefined> = {
  gateway: "🌐",
  switch: "🔀",
  "access-point": "📶",
  device: undefined,
  server: undefined,
};
const osIcons: Record<OperatingSystem, string> = {
  ubuntu: "🟠",
  debian: "🌀",
  "raspberry-pi-os": "🍓",
  windows: "🪟",
  freebsd: "😈",
  dropbear: "📡",
  linux: "🐧",
};

/** The kind of device first, then the operating system the banner names. */
export function iconFor(host: Pick<FoundHost, "kind" | "banner">): string {
  return kindIcons[host.kind] ?? osIcons[osFromBanner(host.banner)];
}

/** One line for a listing: `🌀 server debian OpenSSH_9.2p1`. */
export function summary(host: FoundHost): string {
  const model = host.model === "" ? "" : ` ${host.model}`;
  return `${iconFor(host)} ${roleOf(host)} ${osFromBanner(host.banner)} ${host.banner.software}${model}`;
}

/** A stable GUID from the name, so a rename is the only thing that changes a profile's identity. */
export function guidFor(name: string): string {
  const hex = createHash("sha1")
    .update(`workshop-ssh:${name.toLowerCase()}`)
    .digest("hex");
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80)
    .toString(16)
    .padStart(2, "0");
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}}`;
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** The four numbers of a dotted IPv4 address, or undefined. */
export function octets(
  text: string,
): [number, number, number, number] | undefined {
  const m = ipv4.exec(text);
  if (!m) return undefined;
  const nums = m.slice(1, 5).map(Number);
  const [a, b, c, d] = nums;
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined ||
    nums.some((n) => n > 255)
  )
    return undefined;
  return [a, b, c, d];
}

export const isIpv4 = (text: string): boolean => octets(text) !== undefined;

/** Hosts worth probing: not this-network, loopback, multicast or broadcast. */
function isUnicastIpv4(text: string): boolean {
  const o = octets(text);
  if (!o) return false;
  const [a, , , d] = o;
  return a !== 0 && a !== 127 && a < 224 && d !== 255;
}

/**
 * IPv4 addresses from a neighbour table: `ip neigh` lines, macOS and Linux
 * `arp -a` lines, and Windows `arp -a` rows. Incomplete and failed entries
 * are left out. The result is sorted and has no repeats.
 */
export function parseNeighbors(text: string): string[] {
  const found = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    if (/incomplete|failed|\(incomplete\)/i.test(line)) continue;
    const parenthesised = /\((\d{1,3}(?:\.\d{1,3}){3})\)\s+at\s/.exec(
      line,
    )?.[1];
    // Windows: `192.168.1.5   aa-bb-cc-dd-ee-ff   dynamic`; static rows are broadcast and multicast.
    const windows =
      /^\s*(\d{1,3}(?:\.\d{1,3}){3})\s+[0-9a-f-]{17}\s+dynamic/i.exec(
        line,
      )?.[1];
    const linux = /^(\d{1,3}(?:\.\d{1,3}){3})\s+dev\s+\S+\s+lladdr\s/.exec(
      line,
    )?.[1];
    const address = windows ?? linux ?? parenthesised;
    if (address !== undefined && isUnicastIpv4(address)) found.add(address);
  }
  return sortAddresses([...found]);
}

export function sortAddresses(addresses: readonly string[]): string[] {
  const key = (a: string) => (octets(a) ?? [0, 0, 0, 0]).join(".");
  const num = (a: string) => {
    const o = octets(a);
    return o ? ((o[0] * 256 + o[1]) * 256 + o[2]) * 256 + o[3] : 0;
  };
  return [...new Set(addresses)].sort(
    (a, b) => num(a) - num(b) || key(a).localeCompare(key(b)),
  );
}

/** The usable host addresses of an IPv4 CIDR block (`192.0.2.0/24`), capped at `limit`. A block that is too big is refused. */
export function expandCidr(
  cidr: string,
  limit = 1024,
): { ok: true; addresses: string[] } | { ok: false; reason: string } {
  const m = /^([\d.]+)\/(\d{1,2})$/.exec(cidr.trim());
  const base = m?.[1] === undefined ? undefined : octets(m[1]);
  const bits = Number(m?.[2]);
  if (!base || !Number.isInteger(bits) || bits < 0 || bits > 32)
    return {
      ok: false,
      reason: `${cidr} is not an IPv4 block like 192.0.2.0/24`,
    };
  const size = 2 ** (32 - bits);
  if (size > limit + 2)
    return {
      ok: false,
      reason: `${cidr} has ${size} addresses; the limit is ${limit}. Use a smaller block.`,
    };
  const start =
    ((base[0] * 256 + base[1]) * 256 + base[2]) * 256 +
    base[3] -
    ((((base[0] * 256 + base[1]) * 256 + base[2]) * 256 + base[3]) % size);
  const out: string[] = [];
  const first = bits >= 31 ? 0 : 1;
  const last = bits >= 31 ? size - 1 : size - 2;
  for (let i = first; i <= last; i += 1) {
    const n = start + i;
    out.push(
      `${Math.floor(n / 16777216) % 256}.${Math.floor(n / 65536) % 256}.${Math.floor(n / 256) % 256}.${n % 256}`,
    );
  }
  return { ok: true, addresses: out };
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** A short host name from a reverse-DNS answer: the first label, never an address, never empty. */
export function shortName(answer: string | undefined): string | undefined {
  if (answer === undefined) return undefined;
  const label = answer.trim().replace(/\.$/, "").split(".")[0] ?? "";
  if (label === "" || /^\d+$/.test(label) || isIpv4(answer.trim()))
    return undefined;
  if (/^\d{1,3}[-.]\d{1,3}[-.]\d{1,3}[-.]\d{1,3}/.test(label)) return undefined;
  return label;
}

/** A name that is safe as a Terminal profile name and an `ssh` alias. */
export function cleanName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned === "" ? "host" : cleaned;
}

// ---------------------------------------------------------------------------
// UniFi (the local Network Integration API; the caller fetches, we read)
// ---------------------------------------------------------------------------

export type UnifiEntry = {
  name: string;
  address: string;
  model: string;
  kind: DeviceKind;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The `data` array of a UniFi integration answer, or an empty list. */
export function unifiRows(body: unknown): Record<string, unknown>[] {
  if (!isRecord(body) || !Array.isArray(body["data"])) return [];
  return body["data"].filter(isRecord);
}

/** Devices (`/devices`) have a model and features; clients (`/clients`) are plain servers. */
export function parseUnifi(body: unknown, devices: boolean): UnifiEntry[] {
  const out: UnifiEntry[] = [];
  for (const row of unifiRows(body)) {
    const address = row["ipAddress"];
    const name = row["name"];
    if (typeof address !== "string" || !isIpv4(address)) continue;
    const model = typeof row["model"] === "string" ? row["model"] : "";
    const features = Array.isArray(row["features"])
      ? row["features"].filter((f): f is string => typeof f === "string")
      : [];
    out.push({
      name: typeof name === "string" ? name : "",
      address,
      model,
      kind: devices ? deviceKind(model, features) : "server",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Terminal
// ---------------------------------------------------------------------------

export type TerminalProfile = {
  guid: string;
  name: string;
  commandline: string;
  icon: string;
  colorScheme: string;
  tabTitle: string;
  font?: { face: string };
};

export type FragmentOptions = {
  /** The account to log in as; leave out to let `ssh` decide. */
  user?: string;
  /** A font face for these profiles, such as a Nerd Font. */
  font?: string;
};

/** Make each name unique: a clash gets the last number of its address. */
export function uniqueNames(hosts: readonly FoundHost[]): FoundHost[] {
  const counts = new Map<string, number>();
  for (const h of hosts) {
    const key = cleanName(h.name).toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return hosts.map((h) => {
    const name = cleanName(h.name);
    if ((counts.get(name.toLowerCase()) ?? 0) < 2) return { ...h, name };
    return { ...h, name: `${name}-${h.address.split(".").pop() ?? ""}` };
  });
}

export function profileFor(
  host: FoundHost,
  options: FragmentOptions = {},
): TerminalProfile {
  const target = `${options.user === undefined ? "" : `${options.user}@`}${host.address}`;
  const port = host.port === 22 ? "" : ` -p ${host.port}`;
  const profile: TerminalProfile = {
    guid: guidFor(host.name),
    name: `ssh ${host.name}`,
    commandline: `ssh${port} ${target}`,
    icon: iconFor(host),
    colorScheme: roleSchemes[roleOf(host)],
    tabTitle: host.name,
  };
  if (options.font !== undefined && options.font !== "")
    profile.font = { face: options.font };
  return profile;
}

/** The text of the fragment file: profiles sorted by name, two-space JSON, one final newline. */
export function buildFragment(
  hosts: readonly FoundHost[],
  options: FragmentOptions = {},
): string {
  const profiles = uniqueNames(hosts)
    .map((h) => profileFor(h, options))
    .sort((a, b) => a.name.localeCompare(b.name));
  return `${JSON.stringify({ profiles }, null, 2)}\n`;
}

/** The workshop tasks shown in Windows Terminal's command palette (Ctrl+Shift+P): each types the real command for you. */
export const paletteActions: ReadonlyArray<{ name: string; command: string }> =
  [
    { name: "Workshop: check my setup", command: "workshop doctor" },
    { name: "Workshop: apply my settings", command: "workshop apply" },
    {
      name: "Workshop: update workshop and its tools",
      command: "workshop update",
    },
    { name: "Workshop: add a repository", command: "workshop git browse" },
    { name: "Workshop: what I ran lately", command: "workshop usage" },
    { name: "Workshop: show every command", command: "workshop --help" },
  ];

/** A Windows Terminal fragment holding only command-palette actions; settings.json stays untouched. */
export function paletteFragment(): string {
  return (
    JSON.stringify(
      {
        actions: paletteActions.map((a) => ({
          command: { action: "sendInput", input: `${a.command}\r` },
          name: a.name,
        })),
      },
      null,
      2,
    ) + "\n"
  );
}
