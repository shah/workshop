import { describe, expect, test } from "bun:test";
import {
  advise,
  distroIds,
  installCommand,
  managerFor,
  managers,
  parseOsRelease,
  parseVersion,
  systemName,
  versionAtLeast,
  type MachineFacts,
  type Manager,
} from "./advisor.ts";

const debian = `PRETTY_NAME="Debian GNU/Linux 13 (trixie)"
NAME="Debian GNU/Linux"
ID=debian
`;
const mint = `NAME="Linux Mint"
ID=linuxmint
ID_LIKE="ubuntu debian"
PRETTY_NAME="Linux Mint 22"
`;
const machine = (over: Partial<MachineFacts>): MachineFacts => ({
  platform: "linux",
  omarchy: false,
  release: undefined,
  has: () => false,
  ...over,
});

describe("os-release", () => {
  test("parses ids, id-like and the pretty name", () => {
    expect(parseOsRelease(debian)).toEqual({
      id: "debian",
      idLike: [],
      name: "Debian GNU/Linux 13 (trixie)",
    });
    expect(distroIds(parseOsRelease(mint))).toEqual([
      "linuxmint",
      "ubuntu",
      "debian",
    ]);
    expect(parseOsRelease("")).toEqual({ id: "", idLike: [], name: undefined });
  });
});

describe("package manager", () => {
  const table: ReadonlyArray<readonly [string, Manager]> = [
    [debian, "apt"],
    [mint, "apt"],
    ["ID=fedora\n", "dnf"],
    ['ID=rocky\nID_LIKE="rhel centos fedora"\n', "dnf"],
    ["ID=arch\n", "pacman"],
    ['ID=manjaro\nID_LIKE="arch"\n', "pacman"],
    ["ID=alpine\n", "apk"],
    ['ID=opensuse-leap\nID_LIKE="suse opensuse"\n', "zypper"],
  ];
  for (const [text, expected] of table)
    test(`${text.split("\n")[0]} is ${expected}`, () => {
      expect(managerFor(machine({ release: parseOsRelease(text) }))).toBe(
        expected,
      );
    });
  test("platform rules", () => {
    expect(managerFor(machine({ platform: "macos" }))).toBe("brew");
    expect(
      managerFor(machine({ platform: "windows", has: (c) => c === "winget" })),
    ).toBe("winget");
    expect(managerFor(machine({ platform: "windows" }))).toBeUndefined();
    expect(
      managerFor(
        machine({ omarchy: true, release: parseOsRelease("ID=arch\n") }),
      ),
    ).toBe("omarchy");
    expect(
      managerFor(machine({ platform: "wsl", release: parseOsRelease(debian) })),
    ).toBe("apt");
  });
  test("an unknown distribution falls back to Homebrew only if it is there", () => {
    const release = parseOsRelease("ID=nixos\n");
    expect(managerFor(machine({ release }))).toBeUndefined();
    expect(managerFor(machine({ release, has: (c) => c === "brew" }))).toBe(
      "brew",
    );
    expect(managerFor(machine({}))).toBeUndefined();
  });
  test("system names", () => {
    expect(systemName(machine({ release: parseOsRelease(debian) }))).toBe(
      "Debian GNU/Linux 13 (trixie)",
    );
    expect(systemName(machine({ platform: "wsl" }))).toBe("WSL");
    expect(systemName(machine({ platform: "macos" }))).toBe("macOS");
    expect(systemName(machine({ platform: "windows" }))).toBe("Windows");
  });
});

describe("install commands", () => {
  const cases: Record<Manager, [string, string]> = {
    apt: [
      "sudo apt-get update && sudo apt-get install -y git jq",
      "su -c 'apt-get update && apt-get install -y git jq'",
    ],
    dnf: ["sudo dnf install -y git jq", "su -c 'dnf install -y git jq'"],
    pacman: [
      "sudo pacman -S --needed git jq",
      "su -c 'pacman -S --needed git jq'",
    ],
    apk: ["sudo apk add git jq", "su -c 'apk add git jq'"],
    zypper: [
      "sudo zypper install -y git jq",
      "su -c 'zypper install -y git jq'",
    ],
    brew: ["brew install git jq", "brew install git jq"],
    winget: [
      "winget install --id git -e; winget install --id jq -e",
      "winget install --id git -e; winget install --id jq -e",
    ],
    omarchy: [
      "omarchy pkg add git; omarchy pkg add jq",
      "omarchy pkg add git; omarchy pkg add jq",
    ],
  };
  test.each(managers.map((m) => [m] as const))(
    "%s, with and without sudo",
    (manager) => {
      const [withSudo, withoutSudo] = cases[manager];
      expect(installCommand(manager, ["git", "jq"])).toBe(withSudo);
      expect(installCommand(manager, ["git", "jq"], { hasSudo: false })).toBe(
        withoutSudo,
      );
    },
  );
  test("overrides replace a package's command", () => {
    expect(
      installCommand("omarchy", ["oh-my-posh", "jq"], {
        overrides: { "oh-my-posh": "omarchy pkg aur add oh-my-posh-bin" },
      }),
    ).toBe("omarchy pkg aur add oh-my-posh-bin; omarchy pkg add jq");
  });
});

describe("advice", () => {
  const needs = [
    { tool: "git", packages: { apt: "git", brew: "git" } },
    {
      tool: "eza",
      packages: { brew: "eza" },
      fallback: "eza: download it from github.com/eza-community/eza/releases.",
    },
    { tool: "odd", packages: {} },
  ];
  test("one command for what the manager has, a sentence for the rest", () => {
    expect(advise(needs, "apt", "Debian", { hasSudo: false })).toEqual([
      "su -c 'apt-get update && apt-get install -y git'",
      "eza: download it from github.com/eza-community/eza/releases.",
      "odd: no apt package on Debian; install it from its project's releases.",
    ]);
  });
  test("with no manager, every tool gets a sentence", () => {
    const out = advise(needs, undefined, "NixOS");
    expect(out).toHaveLength(3);
    expect(out[2]).toBe(
      "odd: no known package on NixOS; install it from its project's releases.",
    );
  });
});

describe("versions", () => {
  test("parseVersion", () => {
    expect(parseVersion("git version 2.47.3")).toBe("2.47.3");
    expect(parseVersion("bun 1.4.4 (abc)")).toBe("1.4.4");
    expect(parseVersion("no digits")).toBeUndefined();
  });
  test("versionAtLeast compares numerically, not as text", () => {
    expect(versionAtLeast("1.10.0", "1.9.0")).toBe(true);
    expect(versionAtLeast("1.4.4", "1.4.4")).toBe(true);
    expect(versionAtLeast("1.4.3", "1.4.4")).toBe(false);
    expect(versionAtLeast("2", "1.99.99")).toBe(true);
    expect(versionAtLeast("1.4.4-canary.1", "1.4.4")).toBe(true);
  });
});
