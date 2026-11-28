/**
 * ssh: the pure parts of workshop's SSH help.
 *
 * Reading a public key and its fingerprint, working out how a session logged
 * in (from OpenSSH's own `SSH_CONNECTION`, `ExposeAuthInfo` and log lines),
 * what the client's OS is, the exact commands that copy a key from each kind
 * of client, `~/.ssh/config` host blocks and a read-only reader for
 * `sshd_config`. Nothing here touches the disk or the network: the files and
 * logs are read by the caller and handed in as text, so every function is
 * tested with plain strings.
 *
 * One file, no imports from workshop.
 */
import { createHash } from "node:crypto";
import { posix } from "node:path";

const { basename, dirname, join } = posix;

/** What the caller typed is wrong (a bad target, a bad port); the CLI answers with exit code 2. */
export class InvalidInput extends Error {}

const assertNever = (value: never): never => {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
};

type Env = Readonly<Record<string, string | undefined>>;

const member = <T extends string>(
  list: readonly T[],
  value: string | undefined,
): value is T => value !== undefined && list.some((item) => item === value);

export const clientOses = ["linux", "macos", "windows"] as const;
export type ClientOs = (typeof clientOses)[number];
export type LoginMethod =
  "publickey" | "password" | "keyboard-interactive" | "unknown";
export type SshSession =
  | { kind: "local" }
  | {
      kind: "ssh";
      client: string;
      clientPort: number;
      server: string;
      serverPort: number;
      method: LoginMethod;
      evidence: "login-record" | "sshd-log" | "no-authorized-keys" | "none";
    };
export type SshTarget = { user: string; host: string; port: number };
export type PublicKey = {
  type: string;
  blob: string;
  comment: string;
  options?: string;
};

export const usedPassword = (method: LoginMethod): boolean =>
  method === "password" || method === "keyboard-interactive";

const publicKeyTypes: readonly string[] = [
  "ssh-ed25519",
  "ssh-rsa",
  "ecdsa-sha2-nistp256",
  "ecdsa-sha2-nistp384",
  "ecdsa-sha2-nistp521",
  "sk-ssh-ed25519@openssh.com",
  "sk-ecdsa-sha2-nistp256@openssh.com",
];

/** One authorized_keys or .pub line: optional options, type, base64 blob, comment. */
export function parsePublicKey(line: string): PublicKey | undefined {
  const text = line.trim();
  if (!text || text.startsWith("#")) return;
  const tokens = text.split(/\s+/);
  const at = tokens.findIndex((t) => publicKeyTypes.includes(t));
  if (at < 0) return;
  const type = tokens[at]!;
  const blob = tokens[at + 1];
  if (!blob || !/^[A-Za-z0-9+/]+={0,3}$/.test(blob)) return;
  const raw = Buffer.from(blob, "base64");
  // The blob starts with its own length-prefixed type name; it must agree.
  if (
    raw.length < 4 ||
    raw.subarray(4, 4 + raw.readUInt32BE(0)).toString() !== type
  )
    return;
  return {
    type,
    blob,
    comment: tokens.slice(at + 2).join(" "),
    ...(at > 0 ? { options: tokens.slice(0, at).join(" ") } : {}),
  };
}

/** OpenSSH's SHA256 fingerprint of a key blob. */
export function fingerprint(blob: string): string {
  return (
    "SHA256:" +
    createHash("sha256")
      .update(Buffer.from(blob, "base64"))
      .digest("base64")
      .replace(/=+$/, "")
  );
}

export function parseSshConnection(
  value: string | undefined,
):
  | Omit<Extract<SshSession, { kind: "ssh" }>, "kind" | "method" | "evidence">
  | undefined {
  const [client, clientPort, server, serverPort] = (value ?? "")
    .trim()
    .split(/\s+/);
  const cp = Number(clientPort);
  const sp = Number(serverPort);
  if (!client || !server || !Number.isInteger(cp) || !Number.isInteger(sp))
    return;
  return { client, clientPort: cp, server, serverPort: sp };
}

function loginMethod(token: string | undefined): LoginMethod | undefined {
  if (!token) return;
  if (token === "publickey") return "publickey";
  if (token === "password") return "password";
  if (token.startsWith("keyboard-interactive")) return "keyboard-interactive";
  return "unknown";
}

/** sshd's ExposeAuthInfo file starts each line with the method that succeeded. */
export function methodFromAuthInfo(
  text: string | undefined,
): LoginMethod | undefined {
  return loginMethod(text?.trim().split(/\s+/)[0]);
}

/** The method sshd logged for exactly this connection (client address and port). */
export function methodFromLog(
  text: string,
  user: string,
  client: string,
  clientPort: number,
): LoginMethod | undefined {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `Accepted (\\S+) for ${escape(user)} from ${escape(client)} port ${clientPort}\\b`,
  );
  let found: LoginMethod | undefined;
  for (const line of text.split("\n")) {
    const m = re.exec(line);
    if (m) found = loginMethod(m[1]);
  }
  return found;
}

/**
 * The client's OS, only from what the client itself sent. workshop on the
 * client exports LC_WORKSHOP_OS (an LC_* name that default ssh and sshd configs
 * already send and accept); iTerm2 sends LC_TERMINAL.
 */
export function detectClientOs(
  env: Env,
): { os: ClientOs; evidence: string } | undefined {
  const sent = (
    env["LC_WORKSHOP_OS"] ?? env["WORKSHOP_CLIENT_OS"]
  )?.toLowerCase();
  if (member(clientOses, sent))
    return { os: sent, evidence: "sent by the client's workshop" };
  if (env["LC_TERMINAL"] === "iTerm2")
    return { os: "macos", evidence: "iTerm2 terminal" };
  return undefined;
}

/** `user@host`, `host`, or `user@host:port`-free; the port is separate. */
export function parseTarget(
  text: string,
  defaultUser: string,
  port = 22,
): SshTarget {
  const at = text.lastIndexOf("@");
  const user = at >= 0 ? text.slice(0, at) : defaultUser;
  const host = at >= 0 ? text.slice(at + 1) : text;
  const word = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
  if (!word.test(user) || !word.test(host))
    throw new InvalidInput(`${text} is not a valid [user@]host.`);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new InvalidInput(`${port} is not a valid port.`);
  return { user, host, port };
}

export type CopyStep = { note: string; command: string };

/** What to type, on a machine of this OS, to put its key into `target`. */
export function copyCommands(os: ClientOs, t: SshTarget): CopyStep[] {
  const dest = `${t.user}@${t.host}`;
  const p = t.port !== 22 ? ` -p ${t.port}` : "";
  const test: CopyStep = {
    note: "Check that it works without a password:",
    command: `ssh -o PreferredAuthentications=publickey${p} ${dest} true && echo "key login works"`,
  };
  switch (os) {
    case "linux":
    case "macos":
      return [
        {
          note: "See which public keys you already have (look for id_ed25519.pub):",
          command: "ls ~/.ssh/*.pub",
        },
        {
          note: "Create one only if id_ed25519.pub is missing (does nothing if it exists):",
          command:
            "test -f ~/.ssh/id_ed25519.pub || ssh-keygen -t ed25519 -a 100",
        },
        {
          note: `Copy your key into ${dest} (safe to run twice):`,
          command: `ssh-copy-id -i ~/.ssh/id_ed25519.pub${p} ${dest}`,
        },
        test,
        ...(os === "macos"
          ? [
              {
                note: "Optional: let the macOS keychain remember the passphrase:",
                command: "ssh-add --apple-use-keychain ~/.ssh/id_ed25519",
              },
            ]
          : []),
      ];
    case "windows":
      return [
        {
          note: "See which public keys you already have (look for id_ed25519.pub):",
          command: "Get-ChildItem $env:USERPROFILE\\.ssh\\*.pub",
        },
        {
          note: "Create one only if id_ed25519.pub is missing (does nothing if it exists):",
          command:
            'if (-not (Test-Path "$env:USERPROFILE\\.ssh\\id_ed25519.pub")) { ssh-keygen -t ed25519 -a 100 }',
        },
        {
          note: `Copy your key into ${dest} (PowerShell; safe to run twice):`,
          command: `$k = (Get-Content "$env:USERPROFILE\\.ssh\\id_ed25519.pub").Trim(); ssh${p} ${dest} "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qF '$($k.Split(' ')[1])' ~/.ssh/authorized_keys || echo '$k' >> ~/.ssh/authorized_keys"`,
        },
        test,
        {
          note: "Optional: have Windows remember the passphrase (admin PowerShell for the first line):",
          command:
            "Get-Service ssh-agent | Set-Service -StartupType Automatic; Start-Service ssh-agent; ssh-add $env:USERPROFILE\\.ssh\\id_ed25519",
        },
      ];
    default:
      return assertNever(os);
  }
}

/** The shell command that adds one key to the server's authorized_keys, once. */
export function authorizeScript(key: PublicKey): string {
  const comment = key.comment.replace(/[^A-Za-z0-9@._ -]/g, "_");
  const line = `${key.type} ${key.blob}${comment ? ` ${comment}` : ""}`;
  return `umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qF '${key.blob}' ~/.ssh/authorized_keys || printf '%s\\n' '${line}' >> ~/.ssh/authorized_keys`;
}

// --- ~/.ssh/config host blocks, one marked block per alias

export const hostMarks = (alias: string) => ({
  begin: `# >>> workshop ssh host ${alias} >>>`,
  end: `# <<< workshop ssh host ${alias} <<<`,
});
export const aliasWord = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function hostBlock(
  alias: string,
  t: SshTarget,
  identity?: string,
): string {
  const { begin, end } = hostMarks(alias);
  return [
    begin,
    `Host ${alias}`,
    `    HostName ${t.host}`,
    `    User ${t.user}`,
    ...(t.port !== 22 ? [`    Port ${t.port}`] : []),
    ...(identity
      ? [`    IdentityFile ${identity}`, "    IdentitiesOnly yes"]
      : []),
    "    SendEnv LC_WORKSHOP_OS LC_WORKSHOP_FONTS",
    end,
  ].join("\n");
}

export function listHostAliases(config: string): string[] {
  return [...config.matchAll(/^# >>> workshop ssh host (\S+) >>>$/gm)].map(
    (m) => m[1]!,
  );
}

export function removeHostBlock(config: string, alias: string): string {
  const { begin, end } = hostMarks(alias);
  const lines = config.split("\n");
  const first = lines.indexOf(begin);
  const last = lines.indexOf(end);
  if (first < 0 || last <= first) return config;
  const rest = [...lines.slice(0, first), ...lines.slice(last + 1)];
  return rest.join("\n").replace(/\n{3,}/g, "\n\n");
}

// --- sshd settings, read only (advice, never changes)

/** First value wins, as in sshd; stops at the first Match block. Follows simple Include globs. */
export function parseSshdConfig(
  read: (path: string) => string | undefined,
  list: (dir: string) => string[],
  file = "/etc/ssh/sshd_config",
): Map<string, string> {
  const out = new Map<string, string>();
  let match: string | undefined; // the Match line whose settings we are reading
  const visit = (path: string, depth: number): boolean => {
    const text = read(path);
    if (text === undefined || depth > 3) return true;
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const [word, ...rest] = line.split(/\s+/);
      const key = word!.toLowerCase();
      if (key === "match") {
        match = rest.join(" ");
        continue;
      }
      if (match !== undefined) {
        // Only record what can reopen passwords; the top-level answer stays top-level.
        if (
          key === "passwordauthentication" &&
          rest[0]?.toLowerCase() === "yes" &&
          !out.has("match-password")
        )
          out.set("match-password", match);
        continue;
      }
      if (key === "include") {
        for (const pattern of rest) {
          const full = pattern.startsWith("/")
            ? pattern
            : join(dirname(file), pattern);
          const base = basename(full);
          const rx = new RegExp(
            "^" +
              base
                .replace(/[.+^${}()|[\]\\]/g, "\\$&")
                .replace(/\*/g, ".*")
                .replace(/\?/g, ".") +
              "$",
          );
          for (const name of list(dirname(full))
            .filter((n) => rx.test(n))
            .sort())
            if (!visit(join(dirname(full), name), depth + 1)) return false;
        }
        continue;
      }
      if (!out.has(key)) out.set(key, rest.join(" ").toLowerCase());
    }
    return true;
  };
  visit(file, 0);
  return out;
}
