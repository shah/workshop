import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  InvalidInput,
  authorizeScript,
  copyCommands,
  detectClientOs,
  fingerprint,
  hostBlock,
  listHostAliases,
  methodFromLog,
  parsePublicKey,
  parseSshConnection,
  parseSshdConfig,
  parseTarget,
  removeHostBlock,
  usedPassword,
} from "./ssh.ts";

/** A syntactically real ed25519 key: the blob carries its own type name. */
function key(comment = "me@box"): string {
  const type = Buffer.from("ssh-ed25519");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(type.length);
  const body = Buffer.alloc(36, 7);
  const blob = Buffer.concat([length, type, body]).toString("base64");
  return `ssh-ed25519 ${blob} ${comment}`;
}

describe("public keys", () => {
  test("a key and its comment are read, options kept, and the fingerprint is SHA256", () => {
    const parsed = parsePublicKey(key());
    expect(parsed?.type).toBe("ssh-ed25519");
    expect(parsed?.comment).toBe("me@box");
    const withOptions = parsePublicKey(`no-pty ${key("x")}`);
    expect(withOptions?.options).toBe("no-pty");
    const blob = parsed?.blob ?? "";
    const expected = createHash("sha256")
      .update(Buffer.from(blob, "base64"))
      .digest("base64")
      .replace(/=+$/, "");
    expect(fingerprint(blob)).toBe(`SHA256:${expected}`);
  });

  test("comments, blanks and a key whose blob disagrees with its type are refused", () => {
    expect(parsePublicKey("# a comment")).toBeUndefined();
    expect(parsePublicKey("   ")).toBeUndefined();
    const forged = key().replace("ssh-ed25519", "ssh-rsa");
    expect(parsePublicKey(forged)).toBeUndefined();
  });

  test("the authorize script adds a key once and cleans its comment", () => {
    const parsed = parsePublicKey(key("a;b$c"));
    expect(parsed).toBeDefined();
    const script = parsed ? authorizeScript(parsed) : "";
    expect(script).toContain("grep -qF");
    expect(script).toContain("a_b_c");
    expect(script).not.toContain("a;b$c");
  });
});

describe("how a session logged in", () => {
  test("SSH_CONNECTION names both ends", () => {
    expect(parseSshConnection("10.0.0.2 51000 10.0.0.9 22")).toEqual({
      client: "10.0.0.2",
      clientPort: 51000,
      server: "10.0.0.9",
      serverPort: 22,
    });
    expect(parseSshConnection("nonsense")).toBeUndefined();
  });

  test("the log decides between a key and a password; only a password counts as one", () => {
    const log = [
      "sshd[1]: Accepted publickey for me from 10.0.0.2 port 51000 ssh2",
      "sshd[2]: Accepted password for me from 10.0.0.3 port 51001 ssh2",
    ].join("\n");
    expect(methodFromLog(log, "me", "10.0.0.2", 51000)).toBe("publickey");
    expect(methodFromLog(log, "me", "10.0.0.3", 51001)).toBe("password");
    expect(methodFromLog(log, "me", "10.9.9.9", 1)).toBeUndefined();
    expect(usedPassword("password")).toBe(true);
    expect(usedPassword("keyboard-interactive")).toBe(true);
    expect(usedPassword("publickey")).toBe(false);
  });

  test("the client's OS comes only from what the client sent", () => {
    expect(detectClientOs({ LC_WORKSHOP_OS: "Windows" })?.os).toBe("windows");
    expect(detectClientOs({ LC_TERMINAL: "iTerm2" })?.os).toBe("macos");
    expect(detectClientOs({ LC_WORKSHOP_OS: "plan9" })).toBeUndefined();
    expect(detectClientOs({})).toBeUndefined();
  });
});

describe("targets and copy commands", () => {
  test("user@host, bare host and a default user", () => {
    expect(parseTarget("me@host", "root", 22)).toEqual({
      user: "me",
      host: "host",
      port: 22,
    });
    expect(parseTarget("host", "root", 2222)).toEqual({
      user: "root",
      host: "host",
      port: 2222,
    });
  });

  test("a bad target or port is invalid input, which is a usage error", () => {
    expect(() => parseTarget("a b@host", "root", 22)).toThrow(InvalidInput);
    expect(() => parseTarget("me@host", "root", 70_000)).toThrow(InvalidInput);
  });

  test("every client OS gets at least one command that names the target", () => {
    for (const os of ["linux", "macos", "windows"] as const) {
      const steps = copyCommands(os, { user: "me", host: "box", port: 22 });
      expect(steps.length).toBeGreaterThan(0);
      expect(steps.some((s) => s.command.includes("me@box"))).toBe(true);
    }
  });
});

describe("~/.ssh/config host blocks", () => {
  const target = { user: "me", host: "box.lan", port: 2222 };

  test("a block is listed and removed, and nothing else is touched", () => {
    const mine = "Host mine\n    HostName x\n";
    const config = `${mine}\n${hostBlock("box", target, "~/.ssh/id_ed25519")}\n`;
    expect(listHostAliases(config)).toEqual(["box"]);
    expect(hostBlock("box", target)).toContain("Port 2222");
    expect(hostBlock("box", { ...target, port: 22 })).not.toContain("Port");
    const removed = removeHostBlock(config, "box");
    expect(removed).toContain("Host mine");
    expect(listHostAliases(removed)).toEqual([]);
    expect(removeHostBlock(mine, "box")).toBe(mine);
  });
});

describe("sshd_config", () => {
  const files: Record<string, string> = {
    "/etc/ssh/sshd_config": [
      "# top",
      "Include /etc/ssh/sshd_config.d/*.conf",
      "PasswordAuthentication yes",
      "Match Address 192.168.0.0/16",
      "  PasswordAuthentication yes",
    ].join("\n"),
    "/etc/ssh/sshd_config.d/10.conf":
      "PasswordAuthentication no\nPermitRootLogin no\n",
  };
  const read = (path: string): string | undefined => files[path];
  const list = (dir: string): string[] =>
    dir === "/etc/ssh/sshd_config.d" ? ["10.conf", "ignored.txt"] : [];

  test("the first value wins, includes are followed, and a Match block is only noted", () => {
    const settings = parseSshdConfig(read, list);
    expect(settings.get("passwordauthentication")).toBe("no");
    expect(settings.get("permitrootlogin")).toBe("no");
    expect(settings.get("match-password")).toBe("Address 192.168.0.0/16");
  });

  test("a missing file gives nothing", () => {
    expect(
      parseSshdConfig(
        () => undefined,
        () => [],
      ).size,
    ).toBe(0);
  });
});
