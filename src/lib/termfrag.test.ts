import { describe, expect, test } from "bun:test";
import {
  buildFragment,
  cleanName,
  deviceKind,
  expandCidr,
  guidFor,
  iconFor,
  osFromBanner,
  parseBanner,
  parseNeighbors,
  parseUnifi,
  roleOf,
  shortName,
  summary,
  type FoundHost,
} from "./termfrag.ts";

const host = (over: Partial<FoundHost> = {}): FoundHost => ({
  name: "alpha",
  address: "192.0.2.10",
  port: 22,
  banner: { software: "OpenSSH_9.2p1", comment: "Debian-2" },
  kind: "server",
  model: "",
  source: "subnet",
  ...over,
});

describe("banners", () => {
  test("software and comment", () => {
    expect(parseBanner("SSH-2.0-OpenSSH_9.2p1 Debian-2\r\n")).toEqual({
      software: "OpenSSH_9.2p1",
      comment: "Debian-2",
    });
    expect(parseBanner("HTTP/1.1 400")).toBeUndefined();
  });
  test("operating system", () => {
    const os = (s: string, c = "") => osFromBanner({ software: s, comment: c });
    expect(os("OpenSSH_9.6p1", "Ubuntu-3ubuntu13")).toBe("ubuntu");
    expect(os("OpenSSH_9.2p1", "Debian-2")).toBe("debian");
    expect(os("OpenSSH_9.2p1", "Raspbian-2")).toBe("raspberry-pi-os");
    expect(os("OpenSSH_for_Windows_9.5")).toBe("windows");
    expect(os("OpenSSH_9.5", "FreeBSD-20240701")).toBe("freebsd");
    expect(os("dropbear_2022.83")).toBe("dropbear");
    expect(os("OpenSSH_9.8")).toBe("linux");
  });
});

describe("kinds, roles, icons", () => {
  test("UniFi features beat the model prefix", () => {
    expect(deviceKind("UDM-Pro")).toBe("gateway");
    expect(deviceKind("USW-24", [])).toBe("switch");
    expect(deviceKind("U6-Pro")).toBe("access-point");
    expect(deviceKind("ZZZ", ["accessPoint"])).toBe("access-point");
    expect(deviceKind("UDM", ["switching"])).toBe("switch");
    expect(deviceKind("Other")).toBe("device");
  });
  test("role and icon", () => {
    expect(roleOf(host({ kind: "gateway" }))).toBe("router");
    expect(roleOf(host({ kind: "switch" }))).toBe("network");
    expect(roleOf(host())).toBe("server");
    const box = host({ banner: { software: "dropbear_2022.83", comment: "" } });
    expect(roleOf(box)).toBe("network");
    expect(iconFor(host({ kind: "gateway" }))).toBe("🌐");
    expect(iconFor(host())).toBe("🌀");
    expect(summary(host({ model: "X1" }))).toBe(
      "🌀 server debian OpenSSH_9.2p1 X1",
    );
  });
});

describe("addresses", () => {
  test("neighbor tables", () => {
    const linux =
      "192.0.2.5 dev eth0 lladdr aa:bb:cc:dd:ee:01 REACHABLE\n192.0.2.6 dev eth0  FAILED\n224.0.0.251 dev eth0 lladdr 01:00:5e:00:00:fb PERMANENT\n";
    expect(parseNeighbors(linux)).toEqual(["192.0.2.5"]);
    const mac =
      "? (192.0.2.7) at aa:bb:cc:dd:ee:02 on en0 ifscope [ethernet]\n? (192.0.2.8) at (incomplete) on en0\n";
    expect(parseNeighbors(mac)).toEqual(["192.0.2.7"]);
    const win =
      "Interface: 192.0.2.2 --- 0x4\n  Internet Address      Physical Address      Type\n  192.0.2.1             aa-bb-cc-dd-ee-03     dynamic   \n  192.0.2.255           ff-ff-ff-ff-ff-ff     static    \n  224.0.0.22            01-00-5e-00-00-16     static    \n";
    expect(parseNeighbors(win)).toEqual(["192.0.2.1"]);
  });
  test("CIDR blocks", () => {
    const r = expandCidr("192.0.2.0/30");
    expect(r).toEqual({ ok: true, addresses: ["192.0.2.1", "192.0.2.2"] });
    const wide = expandCidr("10.0.0.0/8");
    expect(wide.ok).toBe(false);
    expect(expandCidr("nonsense").ok).toBe(false);
    const full = expandCidr("192.0.2.0/24");
    expect(full.ok && full.addresses.length).toBe(254);
  });
});

describe("names", () => {
  test("short names", () => {
    expect(shortName("olympia.example.invalid.")).toBe("olympia");
    expect(shortName("192.0.2.9")).toBeUndefined();
    expect(shortName("192-0-2-9.example.invalid")).toBeUndefined();
    expect(shortName(undefined)).toBeUndefined();
    expect(cleanName(" My Host! ")).toBe("My-Host");
  });
});

describe("UniFi", () => {
  test("devices and clients", () => {
    const body = {
      data: [
        { name: "gw", model: "UDM-Pro", ipAddress: "192.0.2.1" },
        { name: "ap", model: "U6-Lite", ipAddress: "192.0.2.3" },
        { name: "none", model: "x" },
      ],
    };
    expect(parseUnifi(body, true).map((e) => e.kind)).toEqual([
      "gateway",
      "access-point",
    ]);
    expect(parseUnifi(body, false).every((e) => e.kind === "server")).toBe(
      true,
    );
    expect(parseUnifi("junk", true)).toEqual([]);
  });
});

describe("fragment", () => {
  test("stable GUID, sorted, unique names, optional user and font", () => {
    expect(guidFor("Alpha")).toBe(guidFor("alpha"));
    expect(guidFor("alpha")).toMatch(
      /^\{[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\}$/,
    );
    const text = buildFragment(
      [
        host({ name: "zed", address: "192.0.2.20", port: 2222 }),
        host({ name: "dup", address: "192.0.2.30" }),
        host({ name: "dup", address: "192.0.2.31" }),
      ],
      { user: "me", font: "Example Nerd Font" },
    );
    expect(
      buildFragment([host({ name: "zed" }), host({ name: "alpha" })]),
    ).toBe(buildFragment([host({ name: "alpha" }), host({ name: "zed" })]));
    const parsed: unknown = JSON.parse(text);
    expect(parsed).toMatchObject({
      profiles: [
        { name: "ssh dup-30", commandline: "ssh me@192.0.2.30" },
        { name: "ssh dup-31" },
        {
          name: "ssh zed",
          commandline: "ssh -p 2222 me@192.0.2.20",
          font: { face: "Example Nerd Font" },
          colorScheme: "One Half Dark",
        },
      ],
    });
    expect(text.endsWith("}\n")).toBe(true);
  });
});

import { paletteActions, paletteFragment } from "./termfrag";

test("the palette fragment has only actions that type a workshop command", () => {
  const parsed = JSON.parse(paletteFragment());
  expect(Object.keys(parsed)).toEqual(["actions"]);
  expect(parsed.actions).toHaveLength(paletteActions.length);
  for (const a of parsed.actions) {
    expect(a.name).toStartWith("Workshop: ");
    expect(a.command.action).toBe("sendInput");
    expect(a.command.input).toStartWith("workshop ");
    expect(a.command.input).toEndWith("\r");
  }
});

import {
  cloudKeyHint,
  formatTrace,
  keyFingerprint,
  mdnsQuery,
  parseGateways,
  parseMdns,
  parseSshConfigHosts,
} from "./termfrag.ts";

describe("hosts from ssh config", () => {
  test("reads plain aliases with HostName and Port, skips wildcards", () => {
    const text = [
      "Host *",
      "  ServerAliveInterval 30",
      "Host nas backup",
      "  HostName 192.0.2.10",
      "  Port 2222",
      "Host=lab",
      "  HostName lab.example.invalid",
      "Match host x",
      "  User nobody",
    ].join("\n");
    expect(parseSshConfigHosts(text)).toEqual([
      { alias: "nas", hostName: "192.0.2.10", port: 2222 },
      { alias: "lab", hostName: "lab.example.invalid", port: 22 },
    ]);
  });
});

describe("gateways", () => {
  test("ip route, ipconfig and route get", () => {
    expect(parseGateways("default via 192.0.2.1 dev eth0 proto dhcp")).toEqual([
      "192.0.2.1",
    ]);
    expect(
      parseGateways(
        "   Default Gateway . . . . . . . . . : 192.0.2.1\r\n   DHCP Server . . . . . . . . . . . : 192.0.2.2",
      ),
    ).toEqual(["192.0.2.1", "192.0.2.2"]);
    expect(parseGateways("   gateway: 198.51.100.1")).toEqual(["198.51.100.1"]);
    expect(parseGateways("nothing here")).toEqual([]);
  });
});

function dnsName(name: string): number[] {
  return [
    ...name
      .split(".")
      .flatMap((l) => [l.length, ...[...l].map((c) => c.charCodeAt(0))]),
    0,
  ];
}
function record(name: string, type: number, data: number[]): number[] {
  return [
    ...dnsName(name),
    0,
    type,
    0,
    1,
    0,
    0,
    0,
    120,
    data.length >> 8,
    data.length & 255,
    ...data,
  ];
}

describe("mDNS", () => {
  test("the query asks for _ssh._tcp.local PTR", () => {
    const q = mdnsQuery();
    expect(q.length).toBe(12 + dnsName("_ssh._tcp.local").length + 4);
    expect(q[5]).toBe(1);
  });
  test("an answer with PTR, SRV and A names one service", () => {
    const instance = "box._ssh._tcp.local";
    const packet = Uint8Array.from([
      0,
      0,
      0x84,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      2,
      ...record("_ssh._tcp.local", 12, dnsName(instance)),
      ...record(instance, 33, [0, 0, 0, 0, 0, 22, ...dnsName("box.local")]),
      ...record("box.local", 1, [192, 0, 2, 7]),
    ]);
    expect(parseMdns([packet, Uint8Array.from([1, 2, 3])])).toEqual([
      { instance, host: "box.local", port: 22, address: "192.0.2.7" },
    ]);
  });
});

describe("UniFi failure trace", () => {
  const key = "super-secret-key-value";
  const entries = [
    {
      label: "console page",
      url: "https://192.0.2.1/",
      withKey: false,
      status: 200,
      ms: 12,
      headers: {},
      body: "<html>",
    },
    {
      label: "info with key",
      url: "https://192.0.2.1/proxy/network/integration/v1/info",
      withKey: true,
      status: 401,
      ms: 30,
      headers: { "x-echo": key },
      body: `denied ${key} ${"x".repeat(2000)}`,
    },
  ];
  test("the key never appears, only its length and hash prefix", () => {
    const text = formatTrace("https://192.0.2.1", key, entries);
    expect(text).not.toContain(key);
    expect(text).toContain(keyFingerprint(key));
    expect(text).toContain("[key redacted]");
    expect(text).toContain("[cut,");
    expect(keyFingerprint(key)).toMatch(/^22 characters, sha256 [0-9a-f]{8}$/);
  });
  test("401 everywhere while the console answers means a cloud key", () => {
    expect(cloudKeyHint(entries)).toContain("cloud (Site Manager) key");
    expect(cloudKeyHint(entries.slice(0, 1))).toBeUndefined();
  });
});
