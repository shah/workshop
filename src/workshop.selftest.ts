/**
 * workshop self-test, run by `workshop test`. Everything happens in a temporary
 * HOME with fake secrets and a local Git fixture. The core rule it proves:
 * every command is safe to re-run, and a second apply or bootstrap reports
 * "No changes needed."
 */
import {
  chmod,
  symlink,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { cpSync, existsSync, readdirSync, realpathSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

type Result = { code: number; out: string; err: string };
type Options = { script: string; remote?: string };

/** A valid ed25519 public key line, made in-process (no ssh-keygen needed). */
function publicKeyLine(comment: string): string {
  const { publicKey } = generateKeyPairSync("ed25519");
  const raw = (
    publicKey.export({ format: "der", type: "spki" }) as Buffer
  ).subarray(-32);
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  const blob = Buffer.concat([
    u32(11),
    Buffer.from("ssh-ed25519"),
    u32(32),
    raw,
  ]);
  return `ssh-ed25519 ${blob.toString("base64")} ${comment}`;
}

export async function selfTest({ script, remote }: Options): Promise<number> {
  const root = await mkdtemp(join(tmpdir(), "workshop-test-"));
  const workshop = dirname(script);
  const bun = process.execPath;
  let failures = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    console.log(
      `${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? `\n     ${detail.trim().split("\n").join("\n     ")}` : ""}`,
    );
    if (!ok) failures++;
  };

  /** PATH under any spelling: Windows calls it Path, and a second key would be ambiguous. */
  function pathOf(env: Record<string, string | undefined>): string {
    for (const [k, v] of Object.entries(env))
      if (k.toUpperCase() === "PATH" && v !== undefined) return v;
    return "";
  }
  /** Git for Windows ships sh.exe beside git; tests that need a POSIX shell use it. */
  function gitShell(): string | undefined {
    const onPath = Bun.which("sh");
    if (onPath) return onPath;
    const git = Bun.which("git");
    if (!git) return undefined;
    const candidate = join(dirname(dirname(git)), "bin", "sh.exe");
    return existsSync(candidate) ? candidate : undefined;
  }
  // The self-test itself runs `sh` in places; Git for Windows has one.
  if (process.platform === "win32" && !Bun.which("sh")) {
    const gitSh = gitShell();
    if (gitSh !== undefined)
      process.env["PATH"] =
        `${pathOf(process.env)}${delimiter}${dirname(gitSh)}`;
  }
  /** The real mise: on PATH, else where the bootstrap puts it. */
  const miseName = process.platform === "win32" ? "mise.exe" : "mise";
  const realMise =
    Bun.which("mise") ??
    join(
      process.env["XDG_DATA_HOME"] ??
        join(
          process.env["HOME"] ?? process.env["USERPROFILE"] ?? "",
          ".local",
          "share",
        ),
      "workshop",
      "bin",
      miseName,
    );
  if (!existsSync(realMise)) {
    console.error(
      "The self-test needs the real mise (it is never stubbed). Run the bootstrap, or install mise from https://mise.jdx.dev.",
    );
    return 1;
  }
  const githubToken =
    process.env["MISE_GITHUB_TOKEN"] ??
    process.env["GITHUB_TOKEN"] ??
    process.env["GH_TOKEN"];
  const shimDir = join(root, "mise-data", "shims");
  /** A mise shim exists under any of the names Windows gives it. */
  const hasShim = (name: string): boolean =>
    [name, `${name}.exe`, `${name}.cmd`].some((f) =>
      existsSync(join(shimDir, f)),
    );
  /** Whether real mise trusts the mise.toml in a directory, as that HOME sees it. */
  const trustReport = (dir: string, e: Record<string, string>): string => {
    const r = Bun.spawnSync([realMise, "trust", "--show"], {
      cwd: dir,
      env: e,
      stdout: "pipe",
      stderr: "pipe",
    });
    return r.stdout.toString() + r.stderr.toString();
  };
  const isTrusted = (dir: string, e: Record<string, string>): boolean =>
    /:\s*trusted\s*$/m.test(trustReport(dir, e));
  const baseEnv = (home: string): Record<string, string> => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v === undefined) continue;
      if (k.toUpperCase() === "PATH") continue; // set once, below
      if (
        /^(XDG_|WORKSPACES_HOME$|CI$|GITHUB_ACTIONS$|CLAUDE_CONFIG_DIR$|CODEX_HOME$|ZDOTDIR$|WORKSHOP_|BUN_INSTALL$|MISE_|GH_|GITHUB_TOKEN$|SSH_CONNECTION$|SSH_CLIENT$|SSH_USER_AUTH$|LC_WORKSHOP_OS$|LC_WORKSHOP_FONTS$|LC_TERMINAL$|CLAUDECODE$|CLAUDE_CODE_ENTRYPOINT$|CODEX_SANDBOX|CURSOR_AGENT$)/.test(
          k,
        )
      )
        continue;
      env[k] = v;
    }
    return {
      ...env,
      // The real mise, always: it is the core, so nothing stands in for it.
      // Every temporary HOME shares one mise data directory, so each tool
      // is downloaded once per run; trust and config stay under each HOME.
      PATH: [
        dirname(realMise),
        pathOf(process.env),
        ...(process.platform === "win32" && gitShell() !== undefined
          ? [dirname(gitShell() ?? "")]
          : []),
      ].join(delimiter),
      HOME: home,
      USERPROFILE: home,
      NO_COLOR: "1",
      WORKSHOP_SHELLS: "bash,zsh,fish,pwsh",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: join(root, "gitconfig"),
      GIT_TERMINAL_PROMPT: "0",
      // One download cache for every temporary HOME, so the pinned Oh My
      // Posh build is fetched (and checksum-verified) at most once per run.
      XDG_CACHE_HOME: join(root, "cache"),
      MISE_DATA_DIR: join(root, "mise-data"),
      // On Windows mise's attestation check cannot find a cache folder once
      // USERPROFILE is a temporary one, so the test turns that check off there.
      // mise-real.yml installs the same tools with the check on, in a real profile.
      ...(process.platform === "win32"
        ? {
            MISE_AQUA_GITHUB_ATTESTATIONS: "false",
            MISE_AQUA_COSIGN: "false",
            MISE_AQUA_SLSA: "false",
            MISE_AQUA_MINISIGN: "false",
            // mise finds its default age key through the real profile folder, not USERPROFILE.
            MISE_SOPS_AGE_KEY_FILE: join(home, ".config", "mise", "age.txt"),
            // And it only treats a config folder as global when told which one it is.
            MISE_CONFIG_DIR: join(home, ".config", "mise"),
          }
        : {}),
      ...(githubToken === undefined ? {} : { MISE_GITHUB_TOKEN: githubToken }),
      // Shell greetings (doctor, update check) are tested on their own below.
      WORKSHOP_GREET: "0",
    };
  };
  await writeFile(
    join(root, "gitconfig"),
    "[user]\n\tname = workshop test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n",
  );

  const home = join(root, "home");
  await mkdir(home, { recursive: true });
  const env = baseEnv(home);
  const cli = (
    args: string[],
    input?: string,
    e: Record<string, string> = env,
  ): Result => {
    const r = Bun.spawnSync([bun, "--no-env-file", script, ...args], {
      cwd: root,
      env: e,
      stdin: input === undefined ? "ignore" : new TextEncoder().encode(input),
      stdout: "pipe",
      stderr: "pipe",
      timeout: 120_000,
    });
    return {
      code: r.exitCode ?? 1,
      out: r.stdout.toString(),
      err: r.stderr.toString(),
    };
  };
  const sh = (
    argv: string[],
    cwd = root,
    e: Record<string, string> = env,
  ): Result => {
    const r = Bun.spawnSync(argv, {
      cwd,
      env: e,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: 120_000,
    });
    return {
      code: r.exitCode ?? 1,
      out: r.stdout.toString(),
      err: r.stderr.toString(),
    };
  };
  const json = <T>(r: Result): T | undefined => {
    try {
      return JSON.parse(r.out) as T;
    } catch {
      return undefined;
    }
  };

  try {
    const mod = await import(script);

    // Command table matches the manifest (and so the ontology).
    const program = await mod.buildCli(mod.makeContext(env));
    const tree: string[] = mod.commandTree(program);
    check(
      "command tree matches manifest",
      JSON.stringify(tree) === JSON.stringify(mod.commandNames),
      tree.join(", "),
    );

    // Existing user files that apply must preserve.
    await writeFile(join(home, ".bashrc"), "export USER_SETTING=kept\n");
    await mkdir(join(home, ".claude"), { recursive: true });
    const claudeBefore =
      JSON.stringify(
        { model: "user-choice", permissions: { defaultMode: "default" } },
        null,
        2,
      ) + "\n";
    await writeFile(join(home, ".claude", "settings.json"), claudeBefore);
    await mkdir(join(home, ".codex"), { recursive: true });
    await writeFile(
      join(home, ".codex", "config.toml"),
      'model = "user-choice"\n',
    );

    const first = json<Array<{ kind: string; label: string }>>(
      cli(["plan", "--json"]),
    );
    check("fresh plan lists changes", !!first && first.length > 0);
    check(
      "fresh plan seeds the private config",
      !!first?.some((s) => s.kind === "seed"),
    );
    check(
      "fresh plan adds one startup entry per shell",
      [
        "bash startup block",
        "zsh startup block",
        "fish startup (conf.d)",
        "pwsh startup block",
      ].every((l) => first?.some((s) => s.label === l)),
    );

    const apply1 = cli(["apply", "--yes"]);
    check("apply succeeds", apply1.code === 0, apply1.err + apply1.out);
    {
      const list = await readFile(
        join(home, ".config", "mise", "conf.d", "workshop.toml"),
        "utf8",
      ).catch(() => "");
      check(
        "the mise tool list tracks the latest Bun and Oh My Posh",
        list.includes('"bun" = "latest"') &&
          list.includes('"oh-my-posh" = "latest"'),
        list,
      );
    }
    {
      const launcher = await readFile(
        join(home, ".local", "bin", "workshop"),
        "utf8",
      ).catch(() => "");
      check(
        "the launcher finds Bun when it runs (mise shim, PATH, mise), and never records the Bun that installed it",
        launcher.includes("/shims/bun") &&
          launcher.includes("exec bun ") &&
          launcher.includes("exec bun@latest") &&
          !launcher.includes(bun.replaceAll("\\", "/")),
        launcher,
      );
    }
    const apply2 = cli(["apply", "--yes"]);
    check(
      "second apply reports no changes",
      apply2.code === 0 && apply2.out.includes("No changes needed."),
      apply2.out + apply2.err,
    );
    const plan2 = json<unknown[]>(cli(["plan", "--json"]));
    check(
      "plan is empty after apply",
      Array.isArray(plan2) && plan2.length === 0,
      JSON.stringify(plan2),
    );
    // The AGENTS.md index: written when absent, our block only, never over a foreign file.
    const agentsPath = join(home, "AGENTS.md");
    const indexText = await readFile(agentsPath, "utf8").catch(() => "");
    check(
      "apply writes ~/AGENTS.md with pointers for agents",
      indexText.includes("workshop context --json") &&
        indexText.includes(">>> workshop agent index >>>"),
      indexText.slice(0, 300),
    );
    await writeFile(agentsPath, `# Mine\n\n${indexText}\nAlso mine\n`);
    cli(["apply", "--yes"]);
    const kept = await readFile(agentsPath, "utf8");
    check(
      "apply keeps what you wrote around our block in AGENTS.md",
      kept.startsWith("# Mine\n") && kept.endsWith("Also mine\n"),
      kept.slice(0, 120),
    );
    await writeFile(agentsPath, "only mine\n");
    const foreign = cli(["apply", "--yes"]);
    const foreignStatus = json<{ agentsFile: { state: string } }>(
      cli(["agent", "status", "--json"]),
    );
    check(
      "apply never touches an AGENTS.md that is not ours, and agent status says so",
      foreign.code === 0 &&
        (await readFile(agentsPath, "utf8")) === "only mine\n" &&
        foreignStatus?.agentsFile.state === "not-ours",
      foreign.out + foreign.err,
    );
    await rm(agentsPath);
    cli(["apply", "--yes"]);

    const applyJson = json<{ applied: unknown[] }>(cli(["apply", "--json"]));
    check(
      "apply --json applies nothing on re-run",
      applyJson?.applied.length === 0,
    );

    const bashrc = await readFile(join(home, ".bashrc"), "utf8");
    check(
      "bashrc keeps user content first",
      bashrc.startsWith("export USER_SETTING=kept\n"),
    );
    check(
      "bashrc has exactly one workshop block",
      bashrc.split("# >>> workshop shell >>>").length === 2,
    );
    const config = join(home, ".config", "workshop", "workshop.conf.ts");
    if (process.platform !== "win32") {
      check(
        "config is mode 0600",
        ((await stat(config)).mode & 0o777) === 0o600,
      );
      check(
        "config directory is mode 0700",
        ((await stat(dirname(config))).mode & 0o777) === 0o700,
      );
    }
    check(
      "strict XDG: CLI installed under ~/.local/share/workshop",
      existsSync(join(home, ".local", "share", "workshop", "workshop.ts")),
    );
    check(
      "theme installed",
      existsSync(
        join(home, ".local", "share", "workshop", "workshop.omp.json"),
      ),
    );
    check(
      "launcher in ~/.local/bin",
      existsSync(join(home, ".local", "bin", "workshop")),
    );
    check(
      "workspaces root defaults to ~/workspaces",
      existsSync(join(home, "workspaces")),
    );

    check(
      "an existing Claude settings.json is left byte-identical",
      (await readFile(join(home, ".claude", "settings.json"), "utf8")) ===
        claudeBefore,
    );
    check(
      "the missing Claude keys are suggested, not written",
      (mod.claudeSuggestion(claudeBefore, true) ?? "").includes("sandbox") &&
        mod.claudeSuggestion(claudeBefore, false) === undefined,
    );
    check(
      "no sandbox on Windows, and a settings file only when none exists",
      (() => {
        const win = JSON.parse(
          mod.claudeSettings(
            undefined,
            mod.sandboxCapable("windows", () => true),
          ) ?? "{}",
        );
        const lin = JSON.parse(
          mod.claudeSettings(
            undefined,
            mod.sandboxCapable("linux", () => true),
          ) ?? "{}",
        );
        const bare = JSON.parse(
          mod.claudeSettings(
            undefined,
            mod.sandboxCapable("linux", () => false),
          ) ?? "{}",
        );
        return (
          win.sandbox === undefined &&
          bare.sandbox === undefined &&
          lin.sandbox?.enabled === true &&
          mod.sandboxCapable("macos", () => false) &&
          mod.claudeSettings("{}\n", true) === "{}\n"
        );
      })(),
    );
    check(
      "a strict sandbox on Windows is flagged",
      mod.claudeSandboxTrap(
        '{"sandbox":{"enabled":true,"allowUnsandboxedCommands":false}}',
        false,
      ) &&
        !mod.claudeSandboxTrap('{"sandbox":{"enabled":false}}', false) &&
        !mod.claudeSandboxTrap(
          '{"sandbox":{"enabled":true,"allowUnsandboxedCommands":false}}',
          true,
        ),
    );
    check(
      "an existing Codex config.toml is left byte-identical",
      (await readFile(join(home, ".codex", "config.toml"), "utf8")) ===
        'model = "user-choice"\n',
    );
    check(
      "Codex defaults are suggested, and written only for a missing file",
      (mod.codexSuggestion('model = "x"\n') ?? "").includes(
        "approval_policy",
      ) &&
        mod.codexSuggestion('default_permissions = "p"\n') === undefined &&
        mod.codexConfig('model = "x"\n') === 'model = "x"\n' &&
        (mod.codexConfig(undefined) ?? "").includes("sandbox_workspace_write"),
    );

    // Config is seeded once and never overwritten by apply.
    const seeded = await readFile(config, "utf8");
    await writeFile(
      config,
      seeded.replace("aliases: {},", 'aliases: { hi: "echo hello" },'),
    );
    await chmod(config, 0o600);
    const apply3 = cli(["apply", "--yes"]);
    check(
      "apply leaves an edited config alone",
      apply3.out.includes("No changes needed.") &&
        (await readFile(config, "utf8")).includes("echo hello"),
      apply3.out + apply3.err,
    );

    // agentsFile settings: a custom path, append to a foreign file, and off.
    const configBefore = await readFile(config, "utf8");
    const customPath = join(home, "notes", "agents.md");
    await mkdir(dirname(customPath), { recursive: true });
    await writeFile(customPath, "# my notes\n");
    await writeFile(
      config,
      configBefore.replace(
        "aliases: { hi",
        'agentsFile: { path: "~/notes/agents.md", existing: "append" },\n  aliases: { hi',
      ),
    );
    cli(["apply", "--yes"]);
    const appended = await readFile(customPath, "utf8").catch(() => "");
    check(
      "agentsFile.path and existing: append add our block to your file and keep your text",
      appended.startsWith("# my notes\n") &&
        appended.includes("workshop context --json"),
      appended.slice(0, 200),
    );
    await rm(customPath);
    await writeFile(
      config,
      configBefore.replace(
        "aliases: { hi",
        "agentsFile: { write: false },\n  aliases: { hi",
      ),
    );
    cli(["apply", "--yes"]);
    check(
      "agentsFile.write: false writes nothing",
      !existsSync(customPath),
      customPath,
    );
    const badConfig = await writeFile(
      config,
      configBefore.replace(
        "aliases: { hi",
        'agentsFile: { existing: "overwrite" },\n  aliases: { hi',
      ),
    ).then(() => cli(["config", "check"]));
    check(
      "agentsFile.existing rejects anything but leave or append",
      badConfig.code !== 0,
      badConfig.out + badConfig.err,
    );
    await writeFile(config, configBefore);
    await rm(join(home, "notes"), { recursive: true, force: true });

    {
      const intelMac = mod
        .wantedTools({ tools: mod.defaultTools }, "darwin", "x64")
        .map(([name]: [string, string]) => name);
      const linux = mod
        .wantedTools({ tools: mod.defaultTools }, "linux", "x64")
        .map(([name]: [string, string]) => name);
      check(
        "Atuin is left out only where mise has no build (Intel macOS)",
        !intelMac.includes("atuin") &&
          intelMac.includes("zoxide") &&
          linux.includes("atuin"),
        intelMac.join(","),
      );
    }

    // Secrets: one age-encrypted file that mise loads (the real round trip is in mise-real.yml).
    const s1 = cli(
      ["config", "set-secret", "DEMO_TOKEN", "--stdin"],
      "secret-value\n",
    );
    check(
      "set-secret saves a secret",
      s1.code === 0 && s1.out.includes("Saved"),
      s1.out + s1.err,
    );
    const s2 = cli(
      ["config", "set-secret", "DEMO_TOKEN", "--stdin"],
      "secret-value\n",
    );
    check(
      "set-secret with the same value changes nothing",
      s2.code === 0 && s2.out.includes("No change"),
      s2.out + s2.err,
    );
    const s3 = cli(
      ["config", "set-secret", "OTHER_TOKEN", "--stdin"],
      "another-value",
    );
    check("set-secret adds a second secret", s3.code === 0, s3.out + s3.err);
    const afterSecret = json<{
      checks: Array<{ check: string; status: string }>;
    }>(cli(["doctor", "--json"]));
    check(
      "doctor sees the age key once a secret is set",
      afterSecret?.checks.some(
        (c) => c.check === "age key" && c.status === "ok",
      ) === true,
      JSON.stringify(afterSecret?.checks.filter((c) => c.check === "age key")),
    );
    const summary = json<{ secrets: number }>(
      cli(["config", "check", "--json"]),
    );
    check(
      "config check counts secrets without values",
      summary?.secrets === 2,
      JSON.stringify(summary),
    );
    check(
      "config check never prints values",
      !cli(["config", "check"]).out.includes("secret-value"),
    );
    // On Windows mise cannot decrypt under a temporary USERPROFILE; mise-real.yml runs these in a real profile.
    if (process.platform !== "win32") {
      const applied = cli(["apply", "--yes"]);
      const miseToml = await readFile(
        join(home, ".config", "mise", "conf.d", "workshop.toml"),
        "utf8",
      ).catch(() => "");
      check(
        "apply points mise at the secrets file with redact on",
        applied.code === 0 &&
          miseToml.includes("_.file") &&
          miseToml.includes("secrets.env.json") &&
          miseToml.includes("redact = true"),
        applied.out + applied.err + miseToml,
      );
      const again = cli(["apply", "--yes"]);
      check(
        "apply again has no changes",
        again.out.includes("No changes needed."),
        again.out + again.err,
      );
    }
    check(
      "no shell init code carries a secret value",
      !cli(["shell", "bash"]).out.includes("secret-value"),
    );

    if (process.platform === "win32") {
      // mise's decryption finds no home directory under a temporary USERPROFILE,
      // so later applies would fail to read the file. mise-real.yml runs the
      // whole round trip in a real profile; here the secrets file goes away.
      await rm(join(home, ".config", "workshop", "secrets.env.json"), {
        force: true,
      });
      cli(["apply", "--yes"]);
    }

    // Shell emit.
    for (const shell of ["bash", "zsh", "fish", "pwsh"]) {
      const a = cli(["shell", shell]);
      const b = cli(["shell", shell]);
      check(
        `shell ${shell}: emits and is stable`,
        a.code === 0 && a.out === b.out && a.out.length > 0,
        a.err,
      );
      check(
        `shell ${shell}: exports WORKSPACES_HOME`,
        a.out.includes("WORKSPACES_HOME"),
      );
      check(`shell ${shell}: user alias present`, a.out.includes("echo hello"));
      const syntax: Record<string, string[] | undefined> = {
        bash: ["bash", "-n"],
        zsh: ["zsh", "-n"],
        fish: ["fish", "--no-execute"],
        pwsh: [
          "pwsh",
          "-NoProfile",
          "-Command",
          "$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:WORKSHOP_PARSE, [ref]$null, [ref]$e); if ($e) { $e | ForEach-Object Message; exit 1 }",
        ],
      };
      const checker = syntax[shell];
      if (checker && Bun.which(checker[0]!)) {
        const path = join(root, `init.${shell}`);
        await writeFile(path, a.out);
        const r =
          shell === "pwsh"
            ? sh(checker, root, { ...env, WORKSHOP_PARSE: path })
            : sh([...checker, path]);
        check(`shell ${shell}: syntax check`, r.code === 0, r.err);
      }
    }
    check("unknown shell is a usage error", cli(["shell", "tcsh"]).code === 2);

    // Each real shell, started interactively in the temporary HOME, loads its
    // one startup entry and gets the helpers, exports and secret wrapper.
    const live: Record<string, string[]> = {
      bash: [
        "bash",
        "-ic",
        `echo "MKCD=$(type -t mkcd)"; echo "GS=$(type -t gs)"; echo "WS=$WORKSPACES_HOME"; echo "MISE=$MISE_SHELL"; echo "OS=$LC_WORKSHOP_OS"`,
      ],
      zsh: [
        "zsh",
        "-ic",
        `echo "MKCD=\${$(whence -w mkcd)#*: }"; echo "GS=\${$(whence -w gs)#*: }"; echo "WS=$WORKSPACES_HOME"; echo "MISE=$MISE_SHELL"; echo "OS=$LC_WORKSHOP_OS"`,
      ],
      fish: [
        "fish",
        "-ic",
        `echo MKCD=(type -t mkcd); echo GS=(type -t gs); echo WS=$WORKSPACES_HOME; echo MISE=$MISE_SHELL; echo OS=$LC_WORKSHOP_OS`,
      ],
      pwsh: [
        "pwsh",
        "-NoLogo",
        "-Command",
        `"MKCD=" + (Get-Command mkcd).CommandType; "GS=" + (Get-Command gs).CommandType; "WS=" + $env:WORKSPACES_HOME; "MISE=" + $env:MISE_SHELL; "OS=" + $env:LC_WORKSHOP_OS`,
      ],
    };
    for (const [shell, argv] of Object.entries(live)) {
      if (!Bun.which(argv[0]!)) continue;
      const r = sh(argv);
      check(
        `interactive ${shell} loads its startup entry end to end`,
        /MKCD=function/i.test(r.out) &&
          /GS=(alias|function)/i.test(r.out) &&
          r.out.includes(`WS=${join(home, "workspaces")}`) &&
          /MISE=(bash|zsh|fish|pwsh)/.test(r.out) &&
          r.out.includes(
            `OS=${process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux"}`,
          ),
        r.out + r.err,
      );
    }

    // After `workshop apply` or `update`, the workshop function re-sources this
    // shell, so a change shows up without a new login.
    {
      const rh = join(root, "reload-home");
      await mkdir(join(rh, ".config", "workshop", "profile.d"), {
        recursive: true,
      });
      const src = join(root, "reload-profile.ts");
      await writeFile(
        src,
        'export const selector = { kind: "always" };\nexport const config = { aliases: { reloadprobe: "echo reloaded" } };\n',
      );
      const re = { ...baseEnv(rh), PROFILE_SRC: src };
      cli(["apply", "--yes"], undefined, re);
      const copy = `cp "$PROFILE_SRC" "$HOME/.config/workshop/profile.d/70-reload.ts"`;
      const reloadLive: Record<string, string[]> = {
        bash: [
          "bash",
          "-ic",
          `echo "FN=$(type -t workshop)"; echo "BEFORE=$(type -t reloadprobe)"; ${copy}; workshop apply --yes >/dev/null 2>&1; echo "AFTER=$(type -t reloadprobe)"`,
        ],
        zsh: [
          "zsh",
          "-ic",
          `echo "FN=\${$(whence -w workshop)#*: }"; echo "BEFORE=\${$(whence -w reloadprobe)#*: }"; ${copy}; workshop apply --yes >/dev/null 2>&1; echo "AFTER=\${$(whence -w reloadprobe)#*: }"`,
        ],
        fish: [
          "fish",
          "-ic",
          `echo FN=(type -t workshop); echo BEFORE=(type -t reloadprobe); ${copy}; workshop apply --yes >/dev/null 2>&1; echo AFTER=(type -t reloadprobe)`,
        ],
      };
      for (const [shell, argv] of Object.entries(reloadLive)) {
        if (!Bun.which(argv[0]!)) continue;
        await rm(join(rh, ".config", "workshop", "profile.d", "70-reload.ts"), {
          force: true,
        });
        const r = sh(argv, root, re);
        check(
          `interactive ${shell}: workshop apply re-sources the running shell`,
          /FN=function/i.test(r.out) &&
            !/BEFORE=(alias|function)/i.test(r.out) &&
            /AFTER=(alias|function)/i.test(r.out),
          r.out + r.err,
        );
      }
      await rm(join(rh, ".config", "workshop", "profile.d", "70-reload.ts"), {
        force: true,
      });
      check(
        "reload advice names the command for your shell",
        mod.reloadCommand("zsh") === 'eval "$(workshop shell zsh)"' &&
          mod.reloadCommand("fish") === "workshop shell fish | source" &&
          mod.reloadCommand("pwsh").includes("Invoke-Expression") &&
          mod.guessShell({ SHELL: "/usr/bin/fish" }) === "fish",
      );
    }

    // Agent mode: plain output when an AI agent drives the shell; agents can't trust profiles.
    {
      const ah = join(root, "agent-home");
      await mkdir(ah);
      const human = baseEnv(ah);
      const agentEnv = { ...human, CLAUDECODE: "1" };
      const humanInit = cli(["shell", "bash"], undefined, human).out;
      const agentInit = cli(["shell", "bash"], undefined, agentEnv).out;
      check(
        "under an agent the shell init has no eza aliases, no prompt theme, and no pagers",
        humanInit.includes("alias ll='eza") &&
          !agentInit.includes("eza") &&
          !agentInit.includes("oh-my-posh") &&
          agentInit.includes("GIT_PAGER") &&
          agentInit.includes("GIT_TERMINAL_PROMPT"),
        agentInit,
      );
      const forced = cli(["shell", "bash"], undefined, {
        ...agentEnv,
        WORKSHOP_AGENT: "0",
      }).out;
      check("WORKSHOP_AGENT=0 turns agent mode off", forced === humanInit);
      check(
        "WORKSHOP_AGENT=1 turns it on without a known variable",
        !cli(["shell", "bash"], undefined, {
          ...human,
          WORKSHOP_AGENT: "1",
        }).out.includes("eza"),
      );
      check(
        "an agent's shell gets no greeting",
        cli(["shell", "bash", "--greet"], undefined, {
          ...agentEnv,
          WORKSHOP_GREET: "1",
        }).err === "",
      );
      check(
        "an agent's shell sets MISE_SAFE=1, yours does not",
        cli(["shell", "bash"], undefined, agentEnv).out.includes("MISE_SAFE") &&
          !humanInit.includes("MISE_SAFE"),
      );
      check(
        "every shell sets MISE_ENV from the platform",
        /MISE_ENV/.test(humanInit) &&
          humanInit.includes(
            process.platform === "darwin"
              ? "macos"
              : process.platform === "win32"
                ? "windows"
                : "linux",
          ),
        humanInit
          .split("\n")
          .filter((l) => l.includes("MISE_ENV"))
          .join("\n"),
      );
      const proj = join(root, "agent-proj");
      await mkdir(proj);
      const inProj = (args: string[], e: Record<string, string>) =>
        sh([bun, "--no-env-file", script, ...args], proj, e);
      inProj(["profile", "init"], human);
      const refused = inProj(["profile", "allow", "--yes"], {
        ...agentEnv,
        WORKSHOP_AGENT: "0",
      });
      check(
        "an agent can't trust a profile file, even with --yes or WORKSHOP_AGENT=0",
        refused.code !== 0 &&
          refused.err.includes("AI agent can't trust") &&
          !isTrusted(proj, human),
        refused.out + refused.err,
      );
      check(
        "you can, in your own terminal",
        inProj(["profile", "allow", "--yes"], human).code === 0,
      );
      const ctxJson = json<{
        agent: boolean;
        platform: string;
        sandbox: { bwrap: boolean };
        tools: Array<{ name: string }>;
        workshop: { version: string };
      }>(inProj(["context", "--json"], agentEnv));
      check(
        "context --json says who and where, and notes the agent",
        ctxJson?.agent === true &&
          ctxJson.workshop.version === mod.cliVersion &&
          typeof ctxJson.sandbox.bwrap === "boolean" &&
          ctxJson.tools.some((t) => t.name === "bun"),
        JSON.stringify(ctxJson),
      );
      const ctxText = inProj(["context"], human);
      check(
        "context prints a compact summary",
        ctxText.code === 0 &&
          ctxText.out.includes("workshop") &&
          ctxText.out.includes("sandbox") &&
          !ctxText.out.includes("agent mode"),
        ctxText.out + ctxText.err,
      );
    }

    // commands: every command is classified, and every query takes --json.
    {
      const infos = json<
        Array<{ name: string; effect: string; json: boolean; source: string }>
      >(cli(["commands", "--json"]));
      // (profile-contributed groups are checked in their own block below)
      check(
        "commands --json lists every command with an effect",
        infos?.filter((c) => c.source === "core").length ===
          mod.commandNames.length &&
          !!infos?.every(
            (c) =>
              c.effect in { query: 1, change: 1, advice: 1, emit: 1, run: 1 },
          ),
        JSON.stringify(infos?.map((c) => c.name)),
      );
      const withoutJson = (infos ?? [])
        .filter((c) => c.effect === "query" && !c.json)
        .map((c) => c.name);
      check(
        "every query command takes --json",
        withoutJson.length === 0,
        withoutJson.join(", "),
      );
      const outside = join(root, "not-a-repo");
      await mkdir(outside);
      const misuse = sh([bun, "--no-env-file", script, "wt", "ls"], outside);
      check(
        "using a command wrongly exits 2",
        misuse.code === 2,
        `${misuse.code} ${misuse.err}`,
      );
      for (const args of [
        ["config", "path", "--json"],
        ["git", "root", "--json"],
        ["ux", "fonts", "status", "--json"],
        ["ssh", "host", "list", "--json"],
        ["ssh", "status", "--json"],
      ])
        check(
          `workshop ${args.join(" ")} prints valid JSON`,
          json(cli(args)) !== undefined,
          cli(args).out + cli(args).err,
        );
    }

    // vscode: fill-only user settings; files with comments are left alone.
    {
      const vh = join(root, "vscode-home");
      await mkdir(vh);
      const ve = { ...baseEnv(vh), VSCODE_IPC_HOOK_CLI: "/dev/null" };
      const vscodeExt = await import(join(dirname(script), "lib", "vscode.ts"));
      const settings = vscodeExt.vscodeSettingsPath(mod.makeContext(ve));
      await mkdir(dirname(settings), { recursive: true });
      await writeFile(
        settings,
        JSON.stringify({ "terminal.integrated.scrollback": 500, "my.own": 1 }),
      );
      const before = await readFile(settings, "utf8");
      const preview = cli(["vscode"], undefined, ve);
      check(
        "vscode previews and changes nothing without --yes",
        preview.code === 0 &&
          preview.out.includes("Would add") &&
          !preview.out.includes("scrollback,") &&
          (await readFile(settings, "utf8")) === before,
        preview.out + preview.err,
      );
      const done = cli(["vscode", "--yes"], undefined, ve);
      const after = JSON.parse(await readFile(settings, "utf8"));
      check(
        "vscode --yes fills unset keys and never changes yours",
        done.code === 0 &&
          after["terminal.integrated.scrollback"] === 500 &&
          after["my.own"] === 1 &&
          String(after["terminal.integrated.fontFamily"]).includes(
            "Nerd Font",
          ) &&
          after["terminal.integrated.shellIntegration.enabled"] === true,
        done.out + done.err,
      );
      check(
        "vscode again reports no changes",
        cli(["vscode", "--yes"], undefined, ve).out.includes(
          "No changes needed",
        ),
      );
      await writeFile(settings, '{\n  // mine\n  "my.own": 1,\n}\n');
      const kept = await readFile(settings, "utf8");
      const commented = cli(["vscode", "--yes"], undefined, ve);
      check(
        "a settings file with comments is never rewritten; the keys to add are printed",
        (await readFile(settings, "utf8")) === kept &&
          commented.out.includes("has comments") &&
          commented.out.includes("terminal.integrated.fontFamily"),
        commented.out + commented.err,
      );
      const info = json<{
        settingsStatus: string;
        missingExtensions: string[];
      }>(cli(["vscode", "--json"], undefined, ve));
      check(
        "vscode --json reports and changes nothing",
        info?.settingsStatus === "commented" &&
          Array.isArray(info.missingExtensions),
      );
      const server = cli(["vscode"], undefined, {
        ...ve,
        SSH_CONNECTION: "192.0.2.10 50000 192.0.2.20 22",
      });
      const machine = vscodeExt.vscodeSettingsPath(
        mod.makeContext({ ...ve, SSH_CONNECTION: "x" }),
        true,
      );
      const filled = cli(["vscode", "--yes"], undefined, {
        ...ve,
        SSH_CONNECTION: "192.0.2.10 50000 192.0.2.20 22",
      });
      const machineSettings = JSON.parse(await readFile(machine, "utf8"));
      check(
        "over SSH it fills the server's Machine settings, leaves the font to your own computer",
        server.out.includes("on your own computer") &&
          filled.code === 0 &&
          machineSettings["terminal.integrated.scrollback"] === 10000 &&
          !("terminal.integrated.fontFamily" in machineSettings),
        server.out + filled.out + filled.err,
      );
    }

    // Profile-contributed commands: a profile's selector turns a command group on.
    if (process.platform !== "win32") {
      const ph = join(root, "ext-home");
      const pdir = join(ph, ".config", "workshop", "profile.d");
      await mkdir(pdir, { recursive: true });
      const pe = baseEnv(ph);
      const bin = join(ph, "bin");
      await mkdir(bin);
      const marker = join(ph, "ext-loaded");
      const extFile = join(ph, "probe-ext.ts");
      await writeFile(
        extFile,
        `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(marker)}, "loaded\\n");
export function register(group, api) {
  group.option("--json", "print JSON").action((o) => {
    console.log(o.json ? JSON.stringify({ ok: true }) : "probe ran");
  });
}
`,
      );
      const profile = (name: string, body: string) =>
        writeFile(join(pdir, name), body, { mode: 0o600 });
      await profile(
        "70-probe.ts",
        `export const selector = { kind: "service", name: "workshop-probe-tool" };
export const commands = {
  group: "probe",
  summary: "Probe command",
  effects: { "": "query" },
  activatesWhen: "workshop-probe-tool is installed",
  advice: "Install workshop-probe-tool.",
  load: () => import(${JSON.stringify(extFile)}),
};
`,
      );
      const off = cli(["probe"], undefined, pe);
      check(
        "a profile's command group is inactive until its service is there; it says how to turn it on and exits 2",
        off.code === 2 &&
          off.err.includes("workshop-probe-tool is installed") &&
          off.err.includes("Install workshop-probe-tool."),
        off.out + off.err,
      );
      const listed = json<
        Array<{ name: string; source: string; active: boolean }>
      >(cli(["commands", "--json"], undefined, pe));
      const entry = listed?.find((c) => c.name === "probe");
      check(
        "commands --json shows the inactive group with its source",
        !!entry && !entry.active && entry.source === "profile:private:70-probe",
        JSON.stringify(entry),
      );
      check("an inactive group never imported its module", !existsSync(marker));
      await writeFile(join(bin, "workshop-probe-tool"), "#!/bin/sh\n", {
        mode: 0o755,
      });
      const withTool = { ...pe, PATH: `${bin}${delimiter}${pe["PATH"] ?? ""}` };
      const on = cli(["probe"], undefined, withTool);
      check(
        "putting the tool on PATH turns the group on",
        on.code === 0 && on.out.includes("probe ran"),
        on.out + on.err,
      );
      check(
        "probe --json works",
        json<{ ok: boolean }>(cli(["probe", "--json"], undefined, withTool))
          ?.ok === true,
      );
      const before = existsSync(marker)
        ? (await readFile(marker, "utf8")).length
        : 0;
      cli(["config", "path", "--json"], undefined, withTool);
      cli(["doctor", "--json"], undefined, withTool);
      const after = existsSync(marker)
        ? (await readFile(marker, "utf8")).length
        : 0;
      check(
        "core commands never load a profile's module (lazy)",
        before > 0 && after === before,
      );
      const active = json<Array<{ name: string; active: boolean }>>(
        cli(["commands", "--json"], undefined, withTool),
      )?.find((c) => c.name === "probe");
      check("commands --json reports it active", active?.active === true);
      const sizeNow = (await readFile(marker, "utf8")).length;
      const shellStart = cli(["shell", "bash"], undefined, withTool);
      check(
        "a shell start does not probe or load command groups",
        shellStart.code === 0 &&
          (await readFile(marker, "utf8")).length === sizeNow,
        shellStart.err,
      );

      // Refused: a core name, a service selector that also sets config, a duplicate group.
      await profile(
        "71-shadow.ts",
        `export const selector = { kind: "always" };
export const commands = { group: "apply", summary: "x", effects: { "": "change" }, activatesWhen: "always", load: () => import(${JSON.stringify(extFile)}) };
`,
      );
      const shadow = cli(["context", "--json"], undefined, withTool);
      const shadowed = cli(["probe"], undefined, withTool);
      check(
        "a profile cannot take a core command's name",
        shadowed.code === 1 && shadowed.err.includes("core command"),
        shadow.err + shadowed.err,
      );
      await rm(join(pdir, "71-shadow.ts"));
      await profile(
        "72-costly.ts",
        `export const selector = { kind: "service", name: "sshd", state: "running" };
export const config = { env: { X: "1" } };
`,
      );
      const costly = cli(["plan", "--json"], undefined, withTool);
      check(
        "a service selector is refused where it would run at every shell start",
        costly.code !== 0 &&
          costly.err.includes("service or container selector"),
        costly.err,
      );
      await rm(join(pdir, "72-costly.ts"));
      await profile(
        "73-twin.ts",
        `export const selector = { kind: "always" };
export const commands = { group: "probe", summary: "x", effects: { "": "change" }, activatesWhen: "always", load: () => import(${JSON.stringify(extFile)}) };
`,
      );
      const twin = cli(["probe"], undefined, withTool);
      check(
        "two profiles cannot provide the same group",
        twin.code === 1 && twin.err.includes("already provided"),
        twin.err,
      );
      await rm(join(pdir, "73-twin.ts"));

      // Facts: service selectors on this machine.
      const facts = mod.factSource(mod.makeContext(withTool));
      check(
        "service installed follows PATH; a made-up service is neither installed nor running",
        facts.service("workshop-probe-tool", "installed") &&
          !facts.service("workshop-no-such-service", "installed") &&
          !facts.service("workshop-no-such-service", "running"),
      );
      check(
        "container selector matches a name or an image's base name, and nothing else",
        mod.containerMatches(
          "web nginx:1.27\nproxy docker.io/library/traefik:v3\n",
          "traefik",
        ) &&
          mod.containerMatches("traefik some/image:1", "TRAEFIK") &&
          !mod.containerMatches("web nginx:1.27\n", "traefik") &&
          !mod.containerMatches("", "traefik"),
      );
      await profile(
        "74-box.ts",
        `export const selector = { kind: "container", name: "workshop-no-such-box" };
export const config = { env: { X: "1" } };
`,
      );
      const box = cli(["plan", "--json"], undefined, withTool);
      check(
        "a container selector is refused where it would run at every shell start",
        box.code !== 0 && box.err.includes("container selector"),
        box.err,
      );
      await rm(join(pdir, "74-box.ts"));
    }

    // signin, agent and config edit in VS Code, with stub tools.
    if (process.platform !== "win32") {
      const th = join(root, "tools-home");
      const bin = join(th, "stubs");
      await mkdir(bin, { recursive: true });
      const log = join(th, "calls.log");
      const stub = (name: string, body: string) =>
        writeFile(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      await stub("codex", `echo "codex $*" >> "${log}"; exit 0`);
      await stub("claude", `echo "claude in $(pwd -P)" >> "${log}"; exit 0`);
      await stub("code", `echo "code $*" >> "${log}"; exit 0`);
      // signin reads GH_TOKEN only where gh is installed; CI containers have none.
      await stub("gh", "exit 0");
      const bare = baseEnv(th);
      const te = {
        ...bare,
        PATH: `${bin}${delimiter}${bare["PATH"] ?? ""}`,
        GH_TOKEN: "not-a-real-token",
      };
      const calls = async () =>
        existsSync(log) ? await readFile(log, "utf8") : "";

      // signin: reports, never prints a token.
      const si = cli(["signin", "--json"], undefined, te);
      const signed =
        json<
          Array<{ service: string; signedIn: boolean | null; command: string }>
        >(si);
      check(
        "signin --json reports each service with the command to sign in",
        !!signed &&
          signed.some((x) => x.service === "github" && x.signedIn === true) &&
          signed.some((x) => x.service === "codex" && x.signedIn === true) &&
          signed.some((x) => x.service === "claude" && x.signedIn === null) &&
          signed.every((x) => x.command.length > 0) &&
          !si.out.includes("not-a-real-token"),
        si.out + si.err,
      );

      // mcp: the read-only commands as tools, over stdio.
      const mcpRun = cli(
        ["mcp"],
        [
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: { protocolVersion: "2025-06-18" },
          }),
          JSON.stringify({
            jsonrpc: "2.0",
            method: "notifications/initialized",
          }),
          JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
          JSON.stringify({
            jsonrpc: "2.0",
            id: 3,
            method: "tools/call",
            params: { name: "workshop_whoami", arguments: { x: "--y" } },
          }),
          JSON.stringify({
            jsonrpc: "2.0",
            id: 4,
            method: "tools/call",
            params: { name: "workshop_apply" },
          }),
        ].join("\n") + "\n",
        te,
      );
      type McpReply = {
        id: number;
        result?: {
          tools?: Array<{ name: string }>;
          isError?: boolean;
          content?: Array<{ text: string }>;
        };
        error?: { code: number };
      };
      const mcpReplies: McpReply[] = mcpRun.out
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l));
      const mcpTools = (
        mcpReplies.find((r) => r.id === 2)?.result?.tools ?? []
      ).map((t) => t.name);
      check(
        "mcp lists only read-only tools (query commands without required arguments), never a change command",
        mcpRun.code === 0 &&
          mcpTools.includes("workshop_whoami") &&
          mcpTools.includes("workshop_doctor") &&
          !mcpTools.some((n) =>
            /apply|uninstall|update|osquery_ask|_new$|_prune$/.test(n),
          ),
        mcpTools.join(", "),
      );
      check(
        "mcp runs a tool as `workshop whoami --json`, ignores arguments, and refuses an unlisted command",
        mcpReplies.find((r) => r.id === 3)?.result?.isError === false &&
          JSON.parse(
            mcpReplies.find((r) => r.id === 3)?.result?.content?.[0]?.text ??
              "{}",
          ).platform !== undefined &&
          mcpReplies.find((r) => r.id === 4)?.error?.code === -32602,
        mcpRun.out.slice(0, 500) + mcpRun.err,
      );

      // pins: offline list, never edits anything
      const pinsOut =
        json<Array<{ name: string; pinned: string; behind?: boolean }>>(
          cli(["pins", "--json"], undefined, te),
        ) ?? [];
      check(
        "pins lists mise and the npm packages offline, without a verdict, and has no pin for the tools that track latest",
        ["mise", "commander"].every((n) =>
          pinsOut.some((p) => p.name === n && p.pinned.length > 0),
        ) &&
          !pinsOut.some((p) => p.name === "bun" || p.name === "oh-my-posh") &&
          pinsOut.every((p) => p.behind === undefined || p.behind === null),
        JSON.stringify(pinsOut).slice(0, 300),
      );

      // agent
      const st = json<{ agents: Array<{ agent: string; installed: boolean }> }>(
        cli(["agent", "status", "--json"], undefined, te),
      );
      check(
        "agent status lists claude and codex",
        st?.agents.find((a) => a.agent === "claude")?.installed === true &&
          st.agents.some((a) => a.agent === "codex"),
      );
      check(
        "agent start refuses an unknown agent",
        cli(["agent", "start", "gemini", "x"], undefined, te).code === 2,
      );
      check(
        "an agent can't start another agent",
        cli(["agent", "start", "claude", "x"], undefined, {
          ...te,
          CLAUDECODE: "1",
        }).code === 2,
      );
      const origin = join(th, "origin.git");
      const repo = join(th, "repo");
      await mkdir(repo, { recursive: true });
      const g = (cwd: string, ...args: string[]) =>
        sh(["git", ...args], cwd, te);
      g(th, "init", "--bare", "--quiet", "-b", "main", origin);
      g(repo, "init", "--quiet", "-b", "main");
      await writeFile(join(repo, "a.txt"), "a\n");
      g(repo, "add", "-A");
      g(
        repo,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        "commit",
        "--quiet",
        "-m",
        "first",
      );
      const started = sh(
        [bun, "--no-env-file", script, "agent", "start", "claude", "feat/x"],
        repo,
        te,
      );
      check(
        "agent start creates the branch worktree and starts the agent in it",
        started.code === 0 &&
          (await calls()).includes(
            `claude in ${realpathSync.native(join(th, "repo.wt", "feat-x"))}`,
          ),
        started.out + started.err + (await calls()),
      );

      // config edit in VS Code goes through a workspace that never auto-saves
      const edit = cli(["config", "edit"], undefined, {
        ...te,
        EDITOR: "code",
      });
      const workspace = join(
        mod.makeContext(te).cacheDir,
        "config.code-workspace",
      );
      check(
        "config edit in VS Code uses a workspace with auto-save and hot exit off",
        edit.code === 0 &&
          (await calls()).includes(`code --wait ${workspace}`) &&
          existsSync(workspace) &&
          (await readFile(workspace, "utf8")).includes(
            '"files.autoSave": "off"',
          ) &&
          (await readFile(workspace, "utf8")).includes(
            '"files.hotExit": "off"',
          ),
        edit.out + edit.err + (await calls()),
      );
    }

    // recommends, the exists selector, and the omarchy-workstation profile.
    if (process.platform !== "win32") {
      const oh = join(root, "omarchy-ws-home");
      const bin = join(oh, "stubs");
      await mkdir(bin, { recursive: true });
      const log = join(oh, "omarchy.log");
      await writeFile(
        join(bin, "omarchy"),
        `#!/bin/sh
echo "omarchy $*" >> "${log}"
if [ "$1" = webapp ] && [ "$2" = install ]; then
  mkdir -p "$HOME/.local/share/applications"
  : > "$HOME/.local/share/applications/$3.desktop"
fi
exit 0
`,
        { mode: 0o755 },
      );
      const bare = baseEnv(oh);
      const oe = { ...bare, PATH: `${bin}${delimiter}${bare["PATH"] ?? ""}` };
      const hypr = join(oh, ".config", "hypr");
      const menuFile = join(
        oh,
        ".config",
        "omarchy",
        "extensions",
        "omarchy-menu.jsonc",
      );
      // Omarchy, but no Hyprland Lua configuration: the profile stays out.
      const without = cli(["apply", "--yes"], undefined, oe);
      check(
        "omarchy-workstation needs the Hyprland Lua config to exist",
        without.code === 0 && !existsSync(join(hypr, "workshop.auto.lua")),
        without.out + without.err,
      );
      await mkdir(hypr, { recursive: true });
      await writeFile(join(hypr, "hyprland.lua"), "-- mine\n");
      await writeFile(
        join(hypr, "bindings.lua"),
        "o.bind('SUPER + T', 'term', 'x')\n",
      );
      await mkdir(dirname(menuFile), { recursive: true });
      await writeFile(menuFile, '{\n  "mine": { "label": "Mine" },\n}\n');
      const first = cli(["apply", "--yes"], undefined, oe);
      const bindings = await readFile(join(hypr, "bindings.lua"), "utf8");
      const menuText = await readFile(menuFile, "utf8");
      check(
        "omarchy-workstation adds the binding file, a Lua block, and menu entries inside the object",
        first.code === 0 &&
          (await readFile(join(hypr, "workshop.auto.lua"), "utf8")).includes(
            "omarchy menu summon workshop",
          ) &&
          bindings.startsWith("o.bind('SUPER + T', 'term', 'x')\n") &&
          bindings.includes(
            "-- >>> workshop profile omarchy-workstation >>>",
          ) &&
          menuText.startsWith(
            "{\n// >>> workshop profile omarchy-workstation >>>",
          ) &&
          menuText.includes('"workshop.status.doctor"') &&
          menuText.includes('"mine"') &&
          menuText.trimEnd().endsWith("}"),
        first.out + first.err + menuText,
      );
      check(
        "the web apps were installed through omarchy",
        (await readFile(log, "utf8")).includes("omarchy webapp install Gmail"),
      );
      const again = cli(["apply", "--yes"], undefined, oe);
      check(
        "a second apply on an Omarchy workstation reports no changes",
        again.out.includes("No changes needed"),
        again.out + again.err,
      );

      // recommends: shown by doctor, never installed.
      const pdir = join(oh, ".config", "workshop", "profile.d");
      await mkdir(pdir, { recursive: true });
      await writeFile(
        join(pdir, "80-suggest.ts"),
        `export const selector = { kind: "always" };
export const recommends = [
  { tool: "workshop-nope", why: "does a thing" },
  { tool: "sh", why: "is always there" },
];
`,
        { mode: 0o600 },
      );
      const rec = json<{ checks: Array<{ check: string; status: string }> }>(
        cli(["doctor", "--json"], undefined, oe),
      );
      check(
        "doctor shows recommendations, warning for a missing tool",
        rec?.checks.find((c) => c.check === "recommended: workshop-nope")
          ?.status === "warn" &&
          rec.checks.find((c) => c.check === "recommended: sh")?.status ===
            "ok",
        JSON.stringify(rec?.checks.map((c) => c.check)),
      );
      await writeFile(
        join(pdir, "80-suggest.ts"),
        `export const selector = { kind: "always" };
export const recommends = [{ tool: "bad tool", why: "x" }];
`,
        { mode: 0o600 },
      );
      const badRec = cli(["plan"], undefined, oe);
      check(
        "a malformed recommends entry is refused",
        badRec.code !== 0 && badRec.err.includes("recommends"),
        badRec.err,
      );
      await rm(join(pdir, "80-suggest.ts"));
    }

    // zoxide: z, zi and cdz in every shell; cd untouched; seeded from checkouts.
    if (process.platform !== "win32") {
      const zh = join(root, "zoxide-home");
      const bin = join(zh, "stubs");
      await mkdir(bin, { recursive: true });
      const log = join(zh, "zoxide.log");
      const db = join(zh, "known");
      await writeFile(
        join(bin, "zoxide"),
        `#!/bin/sh
echo "zoxide $*" >> "${log}"
case "$1" in
  add) echo "$2" >> "${db}" ;;
  query) [ "$2" = --list ] && { cat "${db}" 2>/dev/null; exit 0; }; exit 1 ;;
esac
exit 0
`,
        { mode: 0o755 },
      );
      const bare = baseEnv(zh);
      const ze = { ...bare, PATH: `${bin}${delimiter}${bare["PATH"] ?? ""}` };
      for (const shell of ["bash", "zsh", "fish", "pwsh"]) {
        const out = cli(["shell", shell], undefined, ze).out;
        check(
          `shell ${shell}: zoxide init and cdz, with cd left alone`,
          out.includes("zoxide init") &&
            out.includes("cdz") &&
            !/alias cd=|function cd\b|--cmd cd/.test(out),
          out.slice(0, 200),
        );
      }
      const agentOut = cli(["shell", "bash"], undefined, {
        ...ze,
        CLAUDECODE: "1",
      }).out;
      check(
        "an agent's shell gets no zoxide",
        !agentOut.includes("zoxide init"),
      );
      const checkout = join(zh, "work", "mine");
      await mkdir(checkout, { recursive: true });
      await mkdir(join(zh, ".config", "workshop"), { recursive: true });
      await writeFile(
        join(zh, ".config", "workshop", "workshop.conf.ts"),
        `export default { repositories: [{ name: "mine", source: "${checkout}", path: "${checkout}" }] };\n`,
        { mode: 0o600 },
      );
      const seeded = cli(["apply", "--yes"], undefined, ze);
      check(
        "apply teaches zoxide the registered checkouts",
        seeded.code === 0 &&
          existsSync(db) &&
          (await readFile(db, "utf8")).includes(checkout),
        seeded.out + seeded.err,
      );
      const again = cli(["apply", "--yes"], undefined, ze);
      check(
        "and a second apply changes nothing",
        again.out.includes("No changes needed"),
        again.out + again.err,
      );
    }

    // Atuin on Ctrl-R, fzf pickers, and fish-style extras; none of it for agents.
    if (process.platform !== "win32") {
      const ah = join(root, "atuin-home");
      const bin = join(ah, "stubs");
      await mkdir(bin, { recursive: true });
      await writeFile(
        join(bin, "atuin"),
        `#!/bin/sh
[ "$1" = init ] && { shift; echo "echo atuin-init-ran $*"; }
exit 0
`,
        { mode: 0o755 },
      );
      await writeFile(
        join(bin, "fzf"),
        `#!/bin/sh
echo "__fzf_select__() { :; }; fzf-file-widget() { :; }; echo fzf-init-ran $1"
`,
        { mode: 0o755 },
      );
      const bare = baseEnv(ah);
      const ae = { ...bare, PATH: `${bin}${delimiter}${bare["PATH"] ?? ""}` };
      for (const shell of ["bash", "zsh", "fish", "pwsh"]) {
        const out = cli(["shell", shell], undefined, ae).out;
        check(
          `shell ${shell}: Atuin loads with the up arrow left alone`,
          out.includes(
            `atuin init ${shell === "pwsh" ? "powershell" : shell} --disable-up-arrow`,
          ),
          out.slice(0, 200),
        );
        const fzfAt = out.indexOf("fzf --");
        check(
          `shell ${shell}: fzf ${shell === "pwsh" ? "is left to PSFzf" : "loads before Atuin, so Ctrl-R stays Atuin's"}`,
          shell === "pwsh"
            ? !/fzf --(bash|zsh|fish)\b/.test(out)
            : fzfAt > 0 && fzfAt < out.indexOf("atuin init"),
        );
      }
      const zsh = cli(["shell", "zsh"], undefined, ae).out;
      const bash = cli(["shell", "bash"], undefined, ae).out;
      const pwsh = cli(["shell", "pwsh"], undefined, ae).out;
      check(
        "zsh sources autosuggestions, then highlighting last, only when installed",
        zsh.includes("zsh-autosuggestions.zsh") &&
          zsh.indexOf("zsh-autosuggestions.zsh") <
            zsh.indexOf("zsh-syntax-highlighting.zsh") &&
          zsh.indexOf("fzf-tab") < zsh.indexOf("zsh-autosuggestions.zsh") &&
          !bash.includes("zsh-autosuggestions"),
      );
      check(
        "ble.sh is bash-only and opt-in",
        bash.includes("WORKSHOP_BLE") &&
          bash.includes("ble-attach") &&
          !zsh.includes("blesh"),
      );
      check(
        "PowerShell gets list-view predictions guarded by version",
        pwsh.includes("-PredictionViewStyle ListView") &&
          pwsh.includes("2.2.0"),
      );
      if (Bun.which("pwsh")) {
        // A handler that was there before ours (mise installs one) must still be called, not break every lookup.
        const hintFile = join(root, "hint-test.ps1");
        // A command with a hint that this machine does not have (CI images ship htop, for one).
        const hinted = ["ifconfig", "htop", "sudo", "ln"].find(
          (name) => !Bun.which(name),
        );
        const interactive =
          "-not [Console]::IsInputRedirected -and -not [Console]::IsOutputRedirected";
        await writeFile(
          hintFile,
          `$ExecutionContext.InvokeCommand.CommandNotFoundAction = [EventHandler[Management.Automation.CommandLookupEventArgs]]{ param($s, $e) [Console]::Error.WriteLine("previous saw " + $e.CommandName) }\n${pwsh.replaceAll(interactive, "$true")}\n${hinted}\nnosuchthing\n"errors " + $Error.Count\n`,
        );
        const result = sh([
          "pwsh",
          "-NoProfile",
          "-NonInteractive",
          "-File",
          hintFile,
        ]);
        check(
          "pwsh hints at a Unix command and still calls the handler that was there before",
          (hinted === undefined ||
            result.err.includes(
              `workshop: ${hinted} is not a PowerShell command`,
            )) &&
            result.err.includes("previous saw nosuchthing") &&
            !result.err.includes("System.EventHandler"),
          result.out + result.err,
        );
      }
      const agentOut = cli(["shell", "bash"], undefined, {
        ...ae,
        CLAUDECODE: "1",
      }).out;
      check(
        "an agent's shell gets no Atuin, fzf or ble.sh",
        !/atuin init|fzf --|WORKSHOP_BLE/.test(agentOut),
      );
      for (const shell of ["bash", "zsh"]) {
        if (!Bun.which(shell)) continue; // CI images may not ship zsh
        const file = join(ah, `init.${shell}`);
        await writeFile(file, cli(["shell", shell], undefined, ae).out);
        const ran = sh([shell, "-c", `. "${file}"; . "${file}"`], ah, ae);
        const text = ran.out + ran.err;
        check(
          `${shell}: init runs Atuin and fzf once, even when sourced twice`,
          (text.match(/atuin-init-ran/g) ?? []).length === 1 &&
            (text.match(/fzf-init-ran/g) ?? []).length === 1,
          text.slice(0, 300),
        );
      }
      // fzf's source is a real program, and `fd` is mise's, so no other name is looked for.
      await writeFile(join(bin, "fd"), "#!/bin/sh\nexit 0\n", {
        mode: 0o755,
      });
      {
        const file = join(ah, "init.bash");
        const out = sh(
          ["bash", "-c", `. "${file}"; printf %s "$FZF_DEFAULT_COMMAND"`],
          ah,
          ae,
        ).out;
        check(
          "fzf uses fd as its file source",
          out.trim().split("\n").pop()!.startsWith("fd --type f"),
          out,
        );
        const mine = sh(
          ["bash", "-c", `. "${file}"; printf %s "$FZF_DEFAULT_COMMAND"`],
          ah,
          { ...ae, FZF_DEFAULT_COMMAND: "mine" },
        ).out;
        check(
          "a FZF_DEFAULT_COMMAND you set is kept",
          mine.trim().split("\n").pop() === "mine",
          mine,
        );
      }
      // The Atuin config: unset keys only.
      const cfgDir = join(ah, ".config", "atuin");
      await mkdir(cfgDir, { recursive: true });
      await writeFile(join(cfgDir, "config.toml"), 'style = "full"\n');
      const applied = cli(["apply", "--yes"], undefined, ae);
      const cfg = await readFile(join(cfgDir, "config.toml"), "utf8");
      check(
        "apply fills Atuin's unset keys and keeps yours",
        applied.code === 0 &&
          cfg.includes('style = "full"') &&
          !cfg.includes('style = "compact"') &&
          cfg.includes("auto_sync = false") &&
          cfg.includes("update_check = false") &&
          cfg.includes("secrets_filter = true"),
        applied.out + applied.err + cfg,
      );
      const second = cli(["apply", "--yes"], undefined, ae);
      check(
        "and a second apply changes nothing",
        second.out.includes("No changes needed"),
        second.out + second.err,
      );
    }

    // profile catalog: every profile described, with its guide, whether it applies and how to turn it on.
    if (process.platform !== "win32") {
      const ch = join(root, "catalog-home");
      const pdir = join(ch, ".config", "workshop", "profile.d");
      await mkdir(pdir, { recursive: true });
      const bare = baseEnv(ch);
      type Entry = {
        id: string;
        origin: string;
        title: string;
        summary: string;
        use: string;
        active: boolean;
        appliesWhen: string;
        install?: { command?: string; note?: string };
        docs?: { url?: string; file?: string };
        source: string;
      };
      const facts = json<Record<string, unknown>>(
        cli(["whoami", "--json"], undefined, bare),
      );
      const nothing = join(ch, "facts-nothing.json");
      await writeFile(nothing, JSON.stringify({ ...facts, commands: [] }));
      const off = { ...bare, WORKSHOP_FACTS: nothing };
      const all = json<Entry[]>(
        cli(["profile", "catalog", "--json"], undefined, off),
      );
      const shipped = readdirSync(join(import.meta.dir, "profile.d"))
        .filter((f) => f.endsWith(".ts"))
        .map((f) => f.slice(0, -3));
      check(
        "profile catalog lists every shipped profile with a title, summary and use",
        !!all &&
          shipped.every((id) =>
            all.some(
              (e) =>
                e.id === id &&
                e.origin === "repo" &&
                e.title &&
                e.summary &&
                e.use,
            ),
          ),
        JSON.stringify(all?.map((e) => e.id)),
      );
      check(
        "each shipped profile links its guide on GitHub",
        !!all &&
          all
            .filter((e) => e.origin === "repo")
            .every(
              (e) =>
                e.docs?.url?.endsWith(`/docs/profiles/${e.id}.md`) &&
                e.docs.url.startsWith("https://github.com/shah/workshop/blob/"),
            ),
      );
      const text = cli(
        ["profile", "catalog", "omarchy-workstation"],
        undefined,
        off,
      );
      check(
        "catalog <name> explains it in words",
        text.code === 0 &&
          text.out.includes("Applies when:") &&
          text.out.includes("Use it:") &&
          text.out.includes("Guide: https://github.com/shah/workshop/blob/"),
        text.out + text.err,
      );
      const active = json<Entry[]>(
        cli(["profile", "catalog", "--active", "--json"], undefined, off),
      );
      check(
        "--active lists only what applies here",
        !!active && active.every((e) => e.active),
      );
      const guide = cli(
        ["profile", "catalog", "omarchy-workstation", "--docs"],
        undefined,
        off,
      );
      check(
        "--docs prints the guide offline",
        guide.code === 0 &&
          guide.out.includes("## What it is") &&
          guide.out.includes("## Troubleshooting"),
        guide.err,
      );
      const missing = cli(["profile", "catalog", "nope"], undefined, off);
      check(
        "an unknown name exits 1 and says so",
        missing.code === 1 && missing.err.includes("No profile named nope"),
      );
      await writeFile(
        join(pdir, "mine.ts"),
        `import type { ProfileAbout, Selector } from "${join(import.meta.dir, "workshop.ts")}";
export const selector = { kind: "always" } satisfies Selector;
export const about = { title: "Mine", summary: "My own profile.", use: "Nothing to do." } satisfies ProfileAbout;
`,
        { mode: 0o600 },
      );
      await writeFile(join(pdir, "mine.ts.md"), "# mine\n");
      await writeFile(
        join(pdir, "plain.ts"),
        `export const selector = { kind: "always" };\n`,
        { mode: 0o600 },
      );
      const withPrivate = json<Entry[]>(
        cli(["profile", "catalog", "--json"], undefined, off),
      );
      const mine = withPrivate?.find((e) => e.id === "mine");
      const plain = withPrivate?.find((e) => e.id === "plain");
      check(
        "a private profile shows its own about and local guide; one without about is flagged",
        mine?.origin === "private" &&
          mine.title === "Mine" &&
          !!mine.docs?.file &&
          !mine.docs.url &&
          plain?.summary.includes("No description") === true,
        JSON.stringify([mine, plain]),
      );
      const bad = join(pdir, "bad.ts");
      await writeFile(
        bad,
        `export const selector = { kind: "always" };\nexport const install = { packages: { nix: ["x"] } };\n`,
        { mode: 0o600 },
      );
      const refused = cli(["profile", "catalog"], undefined, off);
      check(
        "an install for a package manager workshop doesn't know is refused",
        refused.code !== 0 && refused.err.includes("nix"),
        refused.err,
      );
      await rm(bad);
    }

    // wt: worktrees next to the repository; prune only what is safe.
    {
      const wh = join(root, "wt-home");
      const repo = join(wh, "repo");
      const originDir = join(wh, "origin.git");
      await mkdir(repo, { recursive: true });
      const we = baseEnv(wh);
      const g = (cwd: string, ...args: string[]) =>
        sh(["git", ...args], cwd, we);
      g(wh, "init", "--bare", "--quiet", "-b", "main", originDir);
      g(repo, "init", "--quiet", "-b", "main");
      await writeFile(join(repo, "a.txt"), "a\n");
      g(repo, "add", "-A");
      g(repo, "commit", "--quiet", "-m", "first");
      g(repo, "remote", "add", "origin", originDir);
      g(repo, "push", "--quiet", "-u", "origin", "main");
      const wt = (args: string[], cwd = repo) =>
        sh([bun, "--no-env-file", script, "wt", ...args], cwd, we);
      const made = wt(["new", "feat/x"]);
      const tree = join(`${repo}.wt`, "feat-x");
      check(
        "wt new creates <repo>.wt/<branch> on a new branch",
        made.code === 0 &&
          existsSync(join(tree, "a.txt")) &&
          g(tree, "branch", "--show-current").out.trim() === "feat/x",
        made.out + made.err,
      );
      check(
        "wt new again changes nothing",
        wt(["new", "feat/x"]).out.includes("No changes needed"),
      );
      check(
        "wt new from inside a worktree finds the same repository",
        wt(["new", "feat/x"], tree).out.includes("No changes needed"),
      );
      wt(["new", "keep/z"]);
      const listed = json<Array<{ branch?: string; main: boolean }>>(
        wt(["ls", "--json"]),
      );
      check(
        "wt ls --json lists the main tree and each worktree",
        listed?.length === 3 &&
          listed[0]?.main === true &&
          listed.some((w) => w.branch === "feat/x"),
        JSON.stringify(listed),
      );
      const none = wt(["prune"]);
      check(
        "wt prune leaves worktrees alone while their remote branch exists",
        none.out.includes("No changes needed"),
        none.out + none.err,
      );
      // A merged pull request: the branch was pushed, then deleted on the remote.
      await writeFile(join(tree, "b.txt"), "b\n");
      g(tree, "add", "-A");
      g(tree, "commit", "--quiet", "-m", "work");
      g(tree, "push", "--quiet", "-u", "origin", "feat/x");
      g(repo, "push", "--quiet", "origin", "--delete", "feat/x");
      g(repo, "fetch", "--quiet", "--prune");
      const preview = wt(["prune"]);
      check(
        "wt prune previews a worktree whose remote branch is gone, and changes nothing",
        preview.out.includes("feat/x") &&
          preview.out.includes("Would prune") &&
          existsSync(tree),
        preview.out + preview.err,
      );
      await writeFile(join(tree, "dirty.txt"), "unsaved\n");
      check(
        "wt prune never touches a worktree with uncommitted changes",
        wt(["prune", "--yes"]).out.includes("No changes needed") &&
          existsSync(tree),
      );
      await rm(join(tree, "dirty.txt"));
      const gone = wt(["prune", "--yes"]);
      check(
        "wt prune --yes removes the clean stale worktree and its branch, and keeps the others",
        gone.code === 0 &&
          !existsSync(tree) &&
          existsSync(join(`${repo}.wt`, "keep-z")) &&
          !g(repo, "branch", "--list", "feat/x").out.trim(),
        gone.out + gone.err,
      );
    }

    // eza: tree, ls, ll, la and exa, with icons unless your fonts are missing.
    {
      const eh = join(root, "eza-home");
      await mkdir(eh);
      const ee = baseEnv(eh);
      const bashInit = cli(["shell", "bash"], undefined, ee).out;
      check(
        "eza aliases: tree, ls, ll, la and exa, with icons and git ignore",
        bashInit.includes(
          "alias tree='eza --icons=auto --group-directories-first --tree --git-ignore'",
        ) &&
          bashInit.includes("alias ll='eza --icons=auto") &&
          bashInit.includes("alias exa='eza'") &&
          bashInit.includes("command -v eza"),
        bashInit,
      );
      check(
        "without eza on PATH the init still gives you ll",
        bashInit.includes("alias ll='ls -al'"),
      );
      check(
        "fish and pwsh get their own eza forms",
        cli(["shell", "fish"], undefined, ee).out.includes("command -sq eza") &&
          cli(["shell", "pwsh"], undefined, ee).out.includes(
            "function global:tree { eza",
          ),
      );
      cli(["ux", "fonts", "missing"], undefined, ee);
      check(
        "icons drop out when you said fonts are missing",
        !cli(["shell", "bash"], undefined, ee).out.includes(
          "alias tree='eza --icons",
        ),
      );
      const mine = join(eh, ".config", "workshop", "profile.d");
      await mkdir(mine, { recursive: true });
      await writeFile(
        join(mine, "60-mine.ts"),
        'export const selector = { kind: "always" };\nexport const config = { aliases: { ll: "echo mine" } };\n',
      );
      const own = cli(["shell", "bash"], undefined, ee).out;
      check(
        "an alias you set yourself is never replaced by eza",
        own.includes("alias ll='echo mine'") && !own.includes("alias ll='eza"),
        own,
      );
      check(
        "eza is a default tool",
        mod.defaultTools.eza === "latest" &&
          mod.ezaCommands(true).tree.includes("--tree"),
      );
    }

    // Directory profiles are mise's: init scaffolds a mise.toml, allow asks mise to trust it.
    {
      const dh = join(root, "dir-home");
      const fresh = join(root, "dir-fresh");
      await mkdir(dh);
      await mkdir(fresh);
      const de = baseEnv(dh);
      cli(["apply", "--yes"], undefined, de);
      const inDir = (args: string[], cwd: string, env = de) =>
        sh([bun, "--no-env-file", script, ...args], cwd, env);
      const i1 = inDir(["profile", "init"], fresh);
      const i2 = inDir(["profile", "init"], fresh);
      check(
        "profile init scaffolds a mise.toml once and never overwrites",
        i1.out.includes("Created") &&
          i2.out.includes("No changes needed") &&
          existsSync(join(fresh, "mise.toml")),
        i1.out + i2.out,
      );
      const noYes = inDir(["profile", "allow"], fresh);
      check(
        "profile allow warns about NO LIMITS, prints the file, and refuses without --yes when not interactive",
        noYes.code !== 0 &&
          noYes.out.includes("NO LIMITS") &&
          noYes.out.includes("[env]") &&
          noYes.err.includes("--yes"),
        noYes.out + noYes.err,
      );
      check(
        "nothing was trusted yet",
        !isTrusted(fresh, de),
        trustReport(fresh, de),
      );
      const yes = inDir(["profile", "allow", "--yes"], fresh);
      check(
        "profile allow --yes makes mise trust that file",
        yes.code === 0 && isTrusted(fresh, de),
        yes.out + yes.err,
      );
      inDir(["profile", "deny"], fresh);
      check("profile deny makes mise stop trusting it", !isTrusted(fresh, de));
    }

    // The checkout is the source: a local bare "origin" stands in for GitHub.
    const fx = join(root, "fixture");
    const origin = join(fx, "origin.git");
    const seed = join(fx, "seed");
    await mkdir(seed, { recursive: true });
    sh(["git", "init", "--bare", "--quiet", "-b", "main", origin]);
    cpSync(workshop, join(seed, "src"), {
      recursive: true,
      filter: (src) => !src.includes("node_modules"),
    });
    const seedGit = (...args: string[]) => sh(["git", "-C", seed, ...args]);
    seedGit("init", "--quiet", "-b", "main");
    seedGit("add", "-A");
    seedGit("commit", "--quiet", "-m", "seed");
    seedGit("push", "--quiet", origin, "main");
    const git = (dir: string, ...args: string[]) =>
      sh(["git", "-C", dir, ...args]).out.trim();
    const seedHead = () => seedGit("rev-parse", "HEAD").out.trim();
    const bootSh = join(workshop, "..", "install", "bootstrap.sh");
    const fromOrigin = (home: string): Record<string, string> => ({
      ...baseEnv(home),
      WORKSHOP_URL: origin,
    });
    const pipedBootstrap = (e: Record<string, string>) =>
      sh(["sh", "-c", `sh < "${bootSh}"`], root, e);
    const checkoutOf = (home: string) =>
      join(home, "workspaces", "github.com", "shah", "workshop");
    const receiptOf = async (home: string) =>
      JSON.parse(
        await readFile(
          join(home, ".local", "state", "workshop", "installed.auto.json"),
          "utf8",
        ),
      ) as { revision: string; checkout: string };

    // Bootstrap: git is required, then clone, install from the checkout.
    {
      // A PATH holding only symlinks to a few tools needs a POSIX system.
      if (process.platform !== "win32") {
        const noGit = join(root, "no-git-bin");
        await mkdir(noGit);
        for (const tool of ["sh", "uname", "dirname", "cat", "grep"]) {
          const found = Bun.which(tool);
          if (found) await symlink(found, join(noGit, tool));
        }
        const gitHome = join(root, "nogit-home");
        await mkdir(gitHome);
        const g = sh(["sh", "-c", `sh < "${bootSh}"`], root, {
          ...fromOrigin(gitHome),
          PATH: noGit,
        });
        check(
          "bootstrap.sh stops without git and says how to install it",
          g.code !== 0 &&
            g.err.includes("needs git") &&
            g.err.includes("Install it with:") &&
            !existsSync(join(gitHome, ".bun")),
          g.out + g.err,
        );
      }

      const bootHome = join(root, "boot-fx-home");
      await mkdir(bootHome);
      const e = fromOrigin(bootHome);
      const r1 = pipedBootstrap(e);
      const checkout = checkoutOf(bootHome);
      check(
        "piped bootstrap.sh clones shah/workshop into the workspaces root and installs",
        r1.code === 0 &&
          existsSync(join(checkout, "src", "workshop.ts")) &&
          existsSync(join(bootHome, ".local", "bin", "workshop")),
        r1.out + r1.err,
      );
      const rc = await receiptOf(bootHome).catch(() => undefined);
      check(
        "the receipt names the checkout and its commit",
        !!rc &&
          realpathSync.native(rc.checkout) === realpathSync.native(checkout) &&
          rc.revision === seedHead(),
        JSON.stringify(rc),
      );
      const r2 = pipedBootstrap(e);
      check(
        "piped bootstrap.sh again reports no changes",
        r2.code === 0 && r2.out.includes("No changes needed."),
        r2.out + r2.err,
      );
      const wrong = join(root, "wrong-origin-home");
      await mkdir(join(checkoutOf(wrong), ".."), { recursive: true });
      sh(["git", "init", "--quiet", checkoutOf(wrong)]);
      sh([
        "git",
        "-C",
        checkoutOf(wrong),
        "remote",
        "add",
        "origin",
        "https://example.invalid/other/repo.git",
      ]);
      const w = pipedBootstrap(fromOrigin(wrong));
      check(
        "bootstrap.sh refuses a checkout of some other repository",
        w.code !== 0 && w.err.includes("something other than shah/workshop"),
        w.err,
      );
      const omar = join(root, "omarchy-home");
      await mkdir(omar);
      const om = pipedBootstrap({
        ...fromOrigin(omar),
        WORKSPACES_HOME: join(omar, "Work"),
      });
      check(
        "bootstrap.sh honours $WORKSPACES_HOME",
        om.code === 0 &&
          existsSync(
            join(
              omar,
              "Work",
              "github.com",
              "shah",
              "workshop",
              "src",
              "workshop.ts",
            ),
          ),
        om.out + om.err,
      );
    }

    // workshop update: fetch, preview, fast-forward, apply; refuses to disturb work.
    {
      const upHome = join(root, "update-home");
      await mkdir(upHome);
      const ue = fromOrigin(upHome);
      pipedBootstrap(ue);
      const checkout = checkoutOf(upHome);
      const launcher = join(upHome, ".local", "bin", "workshop");
      const poshCache = join(
        ue["XDG_CACHE_HOME"] ?? join(upHome, ".cache"),
        "oh-my-posh",
      );
      await mkdir(poshCache, { recursive: true });
      await writeFile(join(poshCache, "init.old.sh"), "stale\n");
      const same = sh([launcher, "update", "--yes"], root, ue);
      check(
        "update with nothing new says so",
        same.code === 0 && same.out.includes("Already up to date"),
        same.out + same.err,
      );
      check(
        "update clears the Oh My Posh cache, not just when something changed",
        !existsSync(poshCache) &&
          same.out.includes("Cleared the Oh My Posh cache"),
        same.out + same.err,
      );
      // A new commit upstream: a new profile.d file.
      await writeFile(
        join(seed, "src", "profile.d", "99-fixture.ts"),
        'import type { Contribution, Selector } from "../workshop.ts";\nexport const selector = { kind: "always" } satisfies Selector;\nexport const config = { env: { WORKSHOP_FIXTURE: "1" } } satisfies Contribution;\nexport const about = { title: "Fixture", summary: "A test profile.", use: "Nothing to do." };\n',
      );
      seedGit("add", "-A");
      seedGit("commit", "--quiet", "-m", "second");
      seedGit("push", "--quiet", origin, "main");
      const available = sh([launcher, "update", "--check"], root, ue);
      check(
        "update --check sees the new upstream commit",
        available.code === 0 && available.out.includes("update is available"),
        available.out + available.err,
      );
      const stale = await receiptOf(upHome);
      check(
        "update --check changes nothing in the checkout",
        git(checkout, "rev-parse", "HEAD") === stale.revision,
      );

      // Refusals leave everything as it was.
      await writeFile(join(checkout, "src", "workshop.omp.json"), "\n", {
        flag: "a",
      });
      const dirty = sh([launcher, "update", "--yes"], root, ue);
      check(
        "update refuses a checkout with uncommitted changes",
        dirty.code !== 0 && dirty.err.includes("uncommitted changes"),
        dirty.out + dirty.err,
      );
      sh(["git", "-C", checkout, "checkout", "--quiet", "--", "."]);
      sh(["git", "-C", checkout, "checkout", "--quiet", "--detach"]);
      const detached = sh([launcher, "update", "--yes"], root, ue);
      check(
        "update refuses a detached checkout",
        detached.code !== 0 && detached.err.includes("detached"),
        detached.out + detached.err,
      );
      sh(["git", "-C", checkout, "checkout", "--quiet", "main"]);
      await writeFile(join(checkout, "local.txt"), "mine\n");
      sh(["git", "-C", checkout, "add", "local.txt"]);
      sh(["git", "-C", checkout, "commit", "--quiet", "-m", "local"]);
      const diverged = sh([launcher, "update", "--yes"], root, ue);
      check(
        "update refuses a diverged checkout",
        diverged.code !== 0 && diverged.err.includes("can't fast-forward"),
        diverged.out + diverged.err,
      );
      sh(["git", "-C", checkout, "reset", "--quiet", "--hard", stale.revision]);
      check(
        "refusals changed nothing",
        git(checkout, "rev-parse", "HEAD") === stale.revision,
      );

      const go = sh([launcher, "update", "--yes"], root, ue);
      const after = await receiptOf(upHome);
      check(
        "update fast-forwards the checkout and applies it",
        go.code === 0 &&
          after.revision === seedHead() &&
          git(checkout, "rev-parse", "HEAD") === seedHead() &&
          existsSync(join(checkout, "src", "profile.d", "99-fixture.ts")),
        go.out + go.err,
      );
      const again = sh([launcher, "update", "--yes"], root, ue);
      check(
        "update again reports no changes",
        again.code === 0 && again.out.includes("Already up to date"),
        again.out + again.err,
      );
      const bare = join(root, "bare-home");
      await mkdir(bare);
      const bareRun = sh(
        [bun, "--no-env-file", script, "update", "--check"],
        root,
        baseEnv(bare),
      );
      check(
        "update without a checkout explains how to install",
        bareRun.code !== 0 &&
          /not installed from a git checkout/.test(bareRun.out + bareRun.err),
        bareRun.out + bareRun.err,
      );
    }

    // A workspaces root behind a symlink (macOS /tmp, a linked ~/Work) is still a checkout.
    {
      const sh1 = join(root, "sym-home");
      const real = join(root, "sym-real");
      const link = join(root, "sym-link");
      await mkdir(sh1);
      await mkdir(real);
      await symlink(
        real,
        link,
        process.platform === "win32" ? "junction" : undefined,
      );
      const se = { ...baseEnv(sh1), WORKSPACES_HOME: link };
      const add1 = cli(
        ["git", "add", origin, "--name", "symfx"],
        undefined,
        se,
      );
      const add2 = cli(
        ["git", "add", origin, "--name", "symfx"],
        undefined,
        se,
      );
      const list = cli(["git", "list"], undefined, se);
      check(
        "a checkout under a symlinked workspaces root is recognised",
        add1.code === 0 &&
          !add2.out.includes("is not a checkout") &&
          !add2.err.includes("not a checkout") &&
          !list.out.includes("not a checkout") &&
          !list.err.includes("not a checkout"),
        add1.out + add1.err + add2.out + add2.err + list.out + list.err,
      );
    }

    // uninstall: previews, removes what workshop made, keeps what is yours.
    {
      const rmHome = join(root, "uninstall-home");
      await mkdir(rmHome);
      await writeFile(join(rmHome, ".bashrc"), "export KEEP=1\n");
      const re = fromOrigin(rmHome);
      pipedBootstrap(re);
      const launcher = join(rmHome, ".local", "bin", "workshop");
      const privateConfig = join(
        rmHome,
        ".config",
        "workshop",
        "workshop.conf.ts",
      );
      const preview = sh([launcher, "uninstall"], root, re);
      check(
        "uninstall previews by default and changes nothing",
        preview.code === 0 &&
          preview.out.includes("would remove") &&
          existsSync(launcher) &&
          (await readFile(join(rmHome, ".bashrc"), "utf8")).includes(
            ">>> workshop shell >>>",
          ),
        preview.out + preview.err,
      );
      // On Windows the launcher is a .cmd that deletes itself mid-run ("The batch
      // file cannot be found"), so run the same command through Bun there.
      const gone = sh(
        process.platform === "win32"
          ? [bun, "--no-env-file", script, "uninstall", "--yes"]
          : [launcher, "uninstall", "--yes"],
        root,
        re,
      );
      const rc = await readFile(join(rmHome, ".bashrc"), "utf8");
      check(
        "uninstall --yes removes the block, launcher, copy, state and cache",
        gone.code === 0 &&
          rc.includes("export KEEP=1") &&
          !rc.includes("workshop") &&
          !existsSync(launcher) &&
          !existsSync(join(rmHome, ".local", "share", "workshop")) &&
          !existsSync(join(rmHome, ".local", "state", "workshop")),
        gone.out + gone.err + rc,
      );
      check(
        "uninstall keeps the private config and the checkout, and says so",
        existsSync(privateConfig) &&
          existsSync(checkoutOf(rmHome)) &&
          gone.out.includes("--purge") &&
          gone.out.includes("rm -rf"),
        gone.out,
      );
      const again = sh(
        [bun, "--no-env-file", script, "uninstall", "--yes", "--purge"],
        root,
        re,
      );
      check(
        "uninstall --purge deletes the private config, and twice is a no-op",
        again.code === 0 &&
          !existsSync(join(rmHome, ".config", "workshop")) &&
          sh(
            [bun, "--no-env-file", script, "uninstall", "--yes", "--purge"],
            root,
            re,
          ).out.includes("No changes needed"),
        again.out + again.err,
      );
    }

    // Shell greeting: doctor on first use per version, update check hourly.
    {
      const greetHome = join(root, "greet-home");
      await mkdir(greetHome);
      pipedBootstrap(fromOrigin(greetHome));
      const pinned = (await receiptOf(greetHome)).revision;
      const ge = {
        ...fromOrigin(greetHome),
        WORKSHOP_GREET: "1",
      };
      const statePath = join(
        greetHome,
        ".local",
        "state",
        "workshop",
        "state.json",
      );
      const plain = cli(["shell", "bash"], undefined, ge);
      const g1 = cli(["shell", "bash", "--greet"], undefined, ge);
      check(
        "first greeted shell runs doctor (on stderr only)",
        g1.code === 0 &&
          g1.err.includes("installs from, and updates") &&
          g1.out === plain.out,
        g1.out + g1.err,
      );
      let state: {
        doctorRanFor?: string;
        update?: { kind: string; latest?: string };
      } = {};
      for (let i = 0; i < 100; i++) {
        try {
          state = JSON.parse(await readFile(statePath, "utf8"));
        } catch {
          /* not written yet */
        }
        if (state.update?.kind === "checked") break;
        await Bun.sleep(100);
      }
      check(
        "background update check records its answer in state.json",
        state.doctorRanFor === mod.cliVersion &&
          state.update?.kind === "checked" &&
          state.update.latest === pinned,
        JSON.stringify(state),
      );
      const g2 = cli(["shell", "bash", "--greet"], undefined, ge);
      check(
        "second greeted shell skips doctor and the fresh update check",
        g2.code === 0 &&
          !g2.err.includes("installs from, and updates") &&
          g2.out === plain.out,
        g2.err,
      );
      const c = cli(["update", "--check"], undefined, ge);
      check(
        "update --check asks the checkout's origin and reports",
        c.code === 0 && c.out.includes("Up to date"),
        c.out + c.err,
      );
      await writeFile(statePath, "{ not json");
      const g3 = cli(["shell", "bash", "--greet"], undefined, ge);
      check(
        "a corrupt state.json never breaks a shell",
        g3.code === 0 && g3.out === plain.out,
        g3.err,
      );
      const off = cli(["shell", "bash", "--greet"], undefined, {
        ...ge,
        WORKSHOP_GREET: "0",
      });
      check("WORKSHOP_GREET=0 keeps shells quiet", off.err === "", off.err);
    }

    // mise: tool list, install through mise, activation, opt-out.
    {
      const miseFile = join(home, ".config", "mise", "conf.d", "workshop.toml");
      const toml = existsSync(miseFile) ? await readFile(miseFile, "utf8") : "";
      check(
        "apply wrote workshop's mise tool list with the default tools",
        ["gh", "ripgrep", "fd", "bat", "fzf", "eza"].every((t) =>
          toml.includes(`"${t}" = "latest"`),
        ),
        toml,
      );
      check(
        "apply installed the default tools through mise",
        hasShim("gh") && hasShim("rg"),
      );
      const d = json<{
        checks: Array<{ check: string; version?: string }>;
        advice: string[];
      }>(cli(["doctor", "--json"]));
      check(
        "doctor finds mise-installed tools and shows their versions",
        ["gh", "rg", "fd", "bat"].every(
          (t) => d?.checks.find((c) => c.check === t)?.version !== undefined,
        ) && !d?.advice.some((a) => /fd-find/.test(a)),
        JSON.stringify(d?.checks.filter((c) => c.version)),
      );
      for (const shell of ["bash", "zsh", "fish", "pwsh"]) {
        const out = cli(["shell", shell]).out;
        check(
          `shell ${shell}: activates mise, tells servers the OS`,
          out.includes(`activate ${shell}`) && out.includes("LC_WORKSHOP_OS"),
        );
      }

      // A private profile can leave a tool out and add one.
      const profileDir = join(home, ".config", "workshop", "profile.d");
      await mkdir(profileDir, { recursive: true });
      const tweak = join(profileDir, "60-tools.ts");
      await writeFile(
        tweak,
        'export const selector = { kind: "always" };\nexport const config = { tools: { bat: false, shfmt: "latest" } };\n',
      );
      const t1 = cli(["apply", "--yes"]);
      const toml2 = await readFile(miseFile, "utf8");
      check(
        "tools: false leaves a tool out and a new tool is added and installed",
        t1.code === 0 &&
          !toml2.includes('"bat"') &&
          toml2.includes('"shfmt" = "latest"') &&
          hasShim("shfmt"),
        t1.out + t1.err + toml2,
      );
      check(
        "apply with a tools change is idempotent",
        cli(["apply", "--yes"]).out.includes("No changes needed."),
      );
      await rm(tweak);
      cli(["apply", "--yes"]);
      check(
        "removing the profile brings the tool list back",
        existsSync(miseFile) &&
          cli(["apply", "--yes"]).out.includes("No changes needed."),
      );
      const bad = join(profileDir, "61-bad.ts");
      await writeFile(
        bad,
        'export const selector = { kind: "always" };\nexport const config = { tools: { "x y": "latest" } };\n',
      );
      const badRun = cli(["plan"]);
      check(
        "an invalid tool name is refused",
        badRun.code !== 0 && (badRun.out + badRun.err).includes("tools"),
        badRun.out + badRun.err,
      );
      await rm(bad);
    }

    // GitHub sign-in: shown by the greeting once a day until done.
    {
      const ghHome = join(root, "gh-home");
      await mkdir(ghHome);
      const ge = {
        ...baseEnv(ghHome),
        WORKSHOP_GREET: "1",
      };
      cli(["apply", "--yes"], undefined, ge);
      const first = cli(["shell", "bash", "--greet"], undefined, ge);
      check(
        "the first greeting leaves the GitHub step to doctor, with no second reminder",
        !first.err.includes("workshop: GitHub is not signed in"),
        first.err,
      );
      const a = cli(["shell", "bash", "--greet"], undefined, ge);
      check(
        "greeting reminds about GitHub sign-in with the command to run",
        a.err.includes("GitHub is not signed in") &&
          a.err.includes("gh auth login"),
        a.err,
      );
      const b = cli(["shell", "bash", "--greet"], undefined, ge);
      check(
        "the GitHub reminder shows once a day",
        !b.err.includes("GitHub is not signed in"),
        b.err,
      );
      const signed = join(root, "gh-signed");
      await mkdir(signed);
      const se = {
        ...baseEnv(signed),
        WORKSHOP_GREET: "1",
        GH_TOKEN: "x",
      };
      const c = cli(["shell", "bash", "--greet"], undefined, se);
      check(
        "no GitHub reminder when a token is present",
        !c.err.includes("GitHub is not signed in"),
        c.err,
      );
    }

    // ssh: keys, authorizing, copy instructions, hosts, the password-login hint.
    {
      const sshHome = join(root, "ssh-home");
      await mkdir(sshHome);
      const se = baseEnv(sshHome);
      const key1 = publicKeyLine("alice@laptop");
      const key2 = publicKeyLine("bob@desktop");
      const parsed = mod.parsePublicKey(key1);
      check(
        "parsePublicKey reads a key and its comment; fingerprint is SHA256",
        parsed?.type === "ssh-ed25519" &&
          parsed.comment === "alice@laptop" &&
          /^SHA256:[A-Za-z0-9+/]{43}$/.test(mod.fingerprint(parsed.blob)),
      );
      check(
        "parsePublicKey refuses a key whose blob does not match its type",
        mod.parsePublicKey("ssh-rsa " + key1.split(" ")[1]) === undefined &&
          mod.parsePublicKey("not a key") === undefined,
      );
      check(
        "parsePublicKey keeps authorized_keys options apart from the key",
        mod.parsePublicKey(`from="10.0.0.0/8",no-pty ${key1}`)?.options ===
          'from="10.0.0.0/8",no-pty',
      );
      const sess0 = cli(["ssh", "authorized"], undefined, se);
      check(
        "ssh authorized with no keys says so",
        sess0.code === 0 && sess0.out.includes("No keys"),
        sess0.out + sess0.err,
      );
      const a1 = cli(["ssh", "authorize", "--key", key1], undefined, se);
      const a2 = cli(["ssh", "authorize", "--key", key1], undefined, se);
      check(
        "ssh authorize adds a key once and is a no-op the second time",
        a1.out.includes("Added 1") &&
          a2.out.includes("No changes needed.") &&
          a2.out.includes("already there"),
        a1.out + a2.out + a1.err + a2.err,
      );
      const file = join(sshHome, ".ssh", "authorized_keys");
      const again = cli(
        ["ssh", "authorize", "--key", key1.replace("alice@laptop", "renamed")],
        undefined,
        se,
      );
      check(
        "a key already authorized is recognized by the key, not its comment",
        again.out.includes("No changes needed.") &&
          (await readFile(file, "utf8")).trim().split("\n").length === 1,
      );
      await writeFile(
        join(root, "more.pub"),
        `${key2}\n# a comment\nnot a key\n`,
      );
      const a3 = cli(
        ["ssh", "authorize", "--file", join(root, "more.pub")],
        undefined,
        se,
      );
      check(
        "ssh authorize --file adds valid keys and skips the rest",
        a3.out.includes("Added 1") && a3.out.includes("not valid"),
        a3.out + a3.err,
      );
      if (process.platform !== "win32") {
        const modes = [
          (await stat(join(sshHome, ".ssh"))).mode & 0o777,
          (await stat(file)).mode & 0o777,
        ];
        check(
          "authorized_keys is 0600 in a 0700 directory",
          modes[0] === 0o700 && modes[1] === 0o600,
          modes.map((m) => m.toString(8)).join(" "),
        );
      }
      const list = json<Array<{ fingerprint: string; comment: string }>>(
        cli(["ssh", "authorized", "--json"], undefined, se),
      );
      check(
        "ssh authorized --json lists fingerprints and comments",
        list?.length === 2 &&
          list[0]!.comment === "alice@laptop" &&
          list[1]!.fingerprint.startsWith("SHA256:"),
      );
      check(
        "ssh authorize needs exactly one source",
        cli(["ssh", "authorize"], undefined, se).code === 2,
      );
      check(
        "ssh authorize refuses a bad GitHub user name",
        cli(["ssh", "authorize", "--github", "-bad"], undefined, se).code === 2,
      );

      // keys: list, fingerprints, loose permissions.
      await writeFile(join(sshHome, ".ssh", "id_ed25519.pub"), key1 + "\n");
      await writeFile(join(sshHome, ".ssh", "id_ed25519"), "private\n", {
        mode: 0o644,
      });
      if (process.platform !== "win32")
        await chmod(join(sshHome, ".ssh", "id_ed25519"), 0o644);
      const keys = cli(["ssh", "keys"], undefined, se);
      check(
        "ssh keys shows the public key and warns about a world-readable private key",
        keys.out.includes(key1) &&
          (process.platform === "win32" || keys.out.includes("chmod 600")) &&
          !keys.out.includes("private\n"),
        keys.out + keys.err,
      );
      check(
        "ssh new leaves an existing key alone",
        cli(["ssh", "new"], undefined, se).out.includes("already exists"),
      );

      // copy: instructions for each OS, filled in from the target.
      const t = mod.parseTarget("shah@example.invalid", "me", 2222);
      const linux = mod
        .copyCommands("linux", t)
        .map((x: { command: string }) => x.command)
        .join("\n");
      const mac = mod
        .copyCommands("macos", t)
        .map((x: { command: string }) => x.command)
        .join("\n");
      const win = mod
        .copyCommands("windows", t)
        .map((x: { command: string }) => x.command)
        .join("\n");
      check(
        "copy instructions: ssh-copy-id on Linux and macOS, PowerShell on Windows, port included",
        linux.includes(
          "ssh-copy-id -i ~/.ssh/id_ed25519.pub -p 2222 shah@example.invalid",
        ) &&
          mac.includes("--apple-use-keychain") &&
          win.includes("Get-Content") &&
          win.includes("ssh -p 2222 shah@example.invalid") &&
          !linux.includes("Get-Content"),
        win,
      );
      check(
        "parseTarget refuses option-looking input",
        (() => {
          try {
            mod.parseTarget("-oProxyCommand=evil@host", "me");
            return false;
          } catch {
            return true;
          }
        })() &&
          (() => {
            try {
              mod.parseTarget("me@-oProxyCommand=evil", "me");
              return false;
            } catch {
              return true;
            }
          })(),
      );
      const ce = { ...se, SSH_CONNECTION: "192.0.2.10 50000 192.0.2.20 2222" };
      const all = cli(["ssh", "copy"], undefined, ce);
      check(
        "ssh copy on a server uses the address the client connected to and shows all three OSes",
        all.out.includes("@192.0.2.20") &&
          all.out.includes("-p 2222") &&
          all.out.includes("Linux") &&
          all.out.includes("macOS") &&
          all.out.includes("Windows"),
        all.out + all.err,
      );
      const smart = cli(["ssh", "copy"], undefined, {
        ...ce,
        LC_WORKSHOP_OS: "macos",
      });
      check(
        "ssh copy shows only the client's OS when the client told us",
        smart.out.includes("macOS") &&
          !smart.out.includes("Windows (PowerShell)") &&
          smart.out.includes("sent by the client"),
        smart.out,
      );
      const iterm = mod.detectClientOs({ LC_TERMINAL: "iTerm2" });
      check(
        "iTerm2 identifies a macOS client; nothing identifies nothing",
        iterm?.os === "macos" && mod.detectClientOs({}) === undefined,
      );
      check(
        "ssh copy --run refuses on a server (no target)",
        cli(["ssh", "copy", "--run"], undefined, ce).code === 2,
      );

      // hosts: one marked block each, idempotent.
      const h1 = cli(
        [
          "ssh",
          "host",
          "add",
          "nas",
          "me@nas.example.invalid",
          "-p",
          "2200",
          "-i",
          "~/.ssh/id_ed25519",
        ],
        undefined,
        se,
      );
      const h2 = cli(
        [
          "ssh",
          "host",
          "add",
          "nas",
          "me@nas.example.invalid",
          "-p",
          "2200",
          "-i",
          "~/.ssh/id_ed25519",
        ],
        undefined,
        se,
      );
      const cfg = await readFile(join(sshHome, ".ssh", "config"), "utf8");
      check(
        "ssh host add writes one block and is a no-op when repeated",
        h1.code === 0 &&
          h2.out.includes("No changes needed.") &&
          cfg.includes("Host nas") &&
          cfg.includes("Port 2200") &&
          cfg.includes("SendEnv LC_WORKSHOP_OS") &&
          cfg.split("# >>> workshop ssh host nas >>>").length === 2,
        h1.out + h2.out + cfg,
      );
      check(
        "ssh host list shows it",
        cli(["ssh", "host", "list"], undefined, se).out.includes("nas"),
      );
      check(
        "ssh host add refuses an option-looking target",
        cli(["ssh", "host", "add", "x", "-oProxyCommand=evil@h"], undefined, se)
          .code !== 0,
      );
      check(
        "ssh host remove removes only that block",
        await (async () => {
          await writeFile(
            join(sshHome, ".ssh", "config"),
            "Host mine\n    User me\n\n" + cfg,
          );
          cli(["ssh", "host", "remove", "nas"], undefined, se);
          const after = await readFile(join(sshHome, ".ssh", "config"), "utf8");
          return after.includes("Host mine") && !after.includes("Host nas");
        })(),
      );

      // ssh discover: a fake SSH server in its own process (the CLI runs synchronously).
      const fake = Bun.spawn(
        [
          bun,
          "--no-env-file",
          "-e",
          "const s=Bun.listen({hostname:'127.0.0.1',port:0,socket:{open(c){c.write('SSH-2.0-OpenSSH_9.2p1 Debian-2\\r\\n');c.end()},data(){}}});console.log(s.port);setTimeout(()=>process.exit(0),60000)",
        ],
        { stdout: "pipe", stderr: "ignore", stdin: "ignore" },
      );
      try {
        const reader = fake.stdout.getReader();
        const port = new TextDecoder()
          .decode((await reader.read()).value)
          .trim();
        const fragment = join(sshHome, "fragment", "ssh-hosts.json");
        const discoverArgs = [
          "ssh",
          "discover",
          "--subnet",
          "127.0.0.1/32",
          "--ports",
          port,
        ];
        const preview = cli(discoverArgs, undefined, se);
        check(
          "ssh discover previews and writes nothing without --add",
          preview.code === 0 &&
            preview.out.includes(`127.0.0.1:${port}`) &&
            preview.out.includes("debian") &&
            !existsSync(fragment),
          preview.out + preview.err,
        );
        // Hosts from ~/.ssh/config: the alias is the command, and an address found some other way wins.
        await mkdir(join(sshHome, ".ssh"), { recursive: true });
        const sshConfig = join(sshHome, ".ssh", "config");
        const hadConfig = existsSync(sshConfig);
        if (!hadConfig) {
          await writeFile(
            sshConfig,
            `Host lab\n  HostName 127.0.0.1\n  Port ${port}\n`,
          );
          const viaConfig = cli(
            ["ssh", "discover", "--json", "--ports", "1"],
            undefined,
            se,
          );
          check(
            "ssh discover reads hosts from ~/.ssh/config and runs ssh <alias>",
            viaConfig.out.includes('"commandline": "ssh lab"') &&
              viaConfig.out.includes('"source": "ssh config"'),
            viaConfig.out + viaConfig.err,
          );
          const both = cli([...discoverArgs, "--json"], undefined, se);
          check(
            "an address already found suppresses its ssh config duplicate",
            !both.out.includes("ssh lab") &&
              both.out.split(`"port": ${port}`).length === 2,
            both.out + both.err,
          );
          await rm(sshConfig);
        }
        const add1 = cli(
          [...discoverArgs, "--add", "--out", fragment],
          undefined,
          se,
        );
        const add2 = cli(
          [...discoverArgs, "--add", "--out", fragment],
          undefined,
          se,
        );
        const written = await readFile(fragment, "utf8");
        check(
          "ssh discover --add writes one Terminal profile and is a no-op when repeated",
          add1.code === 0 &&
            add2.out.includes("No changes needed.") &&
            written.includes(`-p ${port} 127.0.0.1`) &&
            written.includes("One Half Dark"),
          add1.out + add1.err + add2.out + written,
        );
        const clean = cli(
          ["ssh", "discover", "--clean", "--out", fragment],
          undefined,
          se,
        );
        check(
          "ssh discover --clean removes the fragment",
          clean.code === 0 && !existsSync(fragment),
          clean.out + clean.err,
        );
        check(
          "ssh discover refuses a block that is too big",
          cli(["ssh", "discover", "--subnet", "10.0.0.0/8"], undefined, se)
            .code === 2,
        );
      } finally {
        fake.kill();
      }

      // sshd settings (pure parsing): first value wins, Include is followed, Match stops it.
      const files: Record<string, string> = {
        "/etc/ssh/sshd_config":
          "Include /etc/ssh/sshd_config.d/*.conf\nPasswordAuthentication yes\nPermitRootLogin prohibit-password\nMatch User x\nPasswordAuthentication yes\n",
        "/etc/ssh/sshd_config.d/10-a.conf": "PasswordAuthentication no\n",
      };
      const sshd = mod.parseSshdConfig(
        (path: string) => files[path],
        (dir: string) =>
          dir === "/etc/ssh/sshd_config.d" ? ["10-a.conf", "README"] : [],
      );
      check(
        "sshd config parsing: included file first, first value wins",
        sshd.get("passwordauthentication") === "no" &&
          sshd.get("permitrootlogin") === "prohibit-password",
      );
      check(
        "a Match block that reopens passwords is reported, not mistaken for keys only",
        sshd.get("match-password") === "User x",
      );
      const hard = cli(["ssh", "harden"], undefined, se);
      check(
        "ssh harden only prints advice",
        hard.code === 0 && hard.out.includes("never runs it"),
        hard.out + hard.err,
      );

      // How you logged in: log lines, then authorized keys.
      const logText = [
        "Nov 27 12:00:00 h sshd[1]: Accepted publickey for workshop from 192.0.2.9 port 40000 ssh2: ED25519 SHA256:x",
        "Nov 27 12:01:00 h sshd[2]: Accepted password for workshop from 192.0.2.10 port 50000 ssh2",
        "Nov 27 12:02:00 h sshd[3]: Accepted keyboard-interactive/pam for workshop from 192.0.2.11 port 50001 ssh2",
      ].join("\n");
      check(
        "login method is read from the sshd log line for that exact connection",
        mod.methodFromLog(logText, "workshop", "192.0.2.10", 50000) ===
          "password" &&
          mod.methodFromLog(logText, "workshop", "192.0.2.9", 40000) ===
            "publickey" &&
          mod.methodFromLog(logText, "workshop", "192.0.2.11", 50001) ===
            "keyboard-interactive" &&
          mod.methodFromLog(logText, "workshop", "192.0.2.10", 50099) ===
            undefined,
      );

      // The greeting: hint on a password login, once per connection.
      const hintHome = join(root, "hint-home");
      await mkdir(hintHome);
      const hintEnv = {
        ...baseEnv(hintHome),
        WORKSHOP_GREET: "1",
        SSH_CONNECTION: "192.0.2.10 50000 192.0.2.20 22",
        USER: "workshop",
      };
      cli(["apply", "--yes"], undefined, hintEnv);
      const plainShell = cli(["shell", "bash"], undefined, hintEnv);
      const h = cli(["shell", "bash", "--greet"], undefined, hintEnv);
      check(
        "a password login (no authorized keys) shows the SSH key hint on stderr only",
        h.code === 0 &&
          h.err.includes("signed in with a password") &&
          h.err.includes("workshop ssh copy") &&
          h.out === plainShell.out,
        h.err,
      );
      const via = cli(["ssh", "copy"], undefined, hintEnv);
      check(
        "ssh copy shows how to see and create the key only when missing, per OS",
        via.out.includes("ls ~/.ssh/*.pub") &&
          via.out.includes("test -f ~/.ssh/id_ed25519.pub ||") &&
          via.out.includes("Get-ChildItem") &&
          via.out.includes("Test-Path"),
        via.out,
      );
      check(
        "the hint shows once per connection",
        !cli(["shell", "bash", "--greet"], undefined, hintEnv).err.includes(
          "signed in with a password",
        ),
      );
      const other = cli(["shell", "bash", "--greet"], undefined, {
        ...hintEnv,
        SSH_CONNECTION: "192.0.2.10 50001 192.0.2.20 22",
      });
      check(
        "a new connection shows it again",
        other.err.includes("signed in with a password"),
      );
      check(
        "the hint is short: it names the command, not the per-OS steps",
        other.err.includes("workshop ssh copy") &&
          !other.err.includes("ssh-copy-id") &&
          other.err.trim().split("\n").length <= 6,
        other.err,
      );
      const quietHome = join(root, "hint-quiet");
      await mkdir(quietHome);
      const quietEnv = {
        ...hintEnv,
        ...baseEnv(quietHome),
        WORKSHOP_GREET: "1",
        WORKSHOP_SSH_HINT: "0",
      };
      check(
        "WORKSHOP_SSH_HINT=0 silences it",
        !cli(["shell", "bash", "--greet"], undefined, quietEnv).err.includes(
          "signed in with a password",
        ),
      );
      const keyedHome = join(root, "hint-keyed");
      await mkdir(join(keyedHome, ".ssh"), { recursive: true });
      await writeFile(join(keyedHome, ".ssh", "authorized_keys"), key1 + "\n");
      const keyedEnv = {
        ...hintEnv,
        ...baseEnv(keyedHome),
        WORKSHOP_GREET: "1",
      };
      check(
        "no hint when this account already has authorized keys and the login method is unknown",
        !cli(["shell", "bash", "--greet"], undefined, keyedEnv).err.includes(
          "signed in with a password",
        ),
      );
      const dp = cli(["doctor"], undefined, hintEnv);
      check(
        "doctor over SSH after a password login points to workshop ssh copy, every time",
        dp.out.includes("logged in with a password") &&
          dp.out.includes("workshop ssh copy") &&
          !dp.out.includes("ssh-copy-id"),
        dp.out,
      );
      const dk = cli(["doctor"], undefined, keyedEnv);
      check(
        "doctor over SSH with an unknown login method gives the exact sshd line",
        dk.out.includes("ExposeAuthInfo yes") &&
          dk.out.includes("systemctl reload") &&
          dk.out.includes("log out and back in"),
        dk.out,
      );
      check(
        "the update notice has color on a terminal and none off it",
        mod
          .updateNotice(
            {
              kind: "checked",
              at: "x",
              ref: "main",
              latest: "b".repeat(40),
              installed: "a".repeat(40),
            },
            "a".repeat(40),
            true,
          )
          ?.includes("\x1b[") === true &&
          !mod
            .updateNotice(
              {
                kind: "checked",
                at: "x",
                ref: "main",
                latest: "b".repeat(40),
                installed: "a".repeat(40),
              },
              "a".repeat(40),
            )
            ?.includes("\x1b["),
      );
      const localHome = join(root, "hint-local");
      await mkdir(localHome);
      const localEnv = { ...baseEnv(localHome), WORKSHOP_GREET: "1" };
      check(
        "no hint on a local console",
        !cli(["shell", "bash", "--greet"], undefined, localEnv).err.includes(
          "signed in with a password",
        ),
      );
      const st = cli(["ssh", "status"], undefined, hintEnv);
      check(
        "ssh status reports the password login and the next step",
        st.code === 0 &&
          st.out.includes("with a password") &&
          st.out.includes("To copy a key into") &&
          st.out.includes("ssh-copy-id"),
        st.out + st.err,
      );
    }

    // Update notices only count for the install they were checked against.
    {
      const a = "a".repeat(40);
      const b = "b".repeat(40);
      const at = new Date().toISOString();
      const checked = (installed: string, latest: string) => ({
        kind: "checked" as const,
        at,
        ref: "main",
        latest,
        installed,
      });
      check(
        "an update notice shows when the check was made against this install",
        mod.updateNotice(checked(a, b), a)?.includes("update available") ===
          true,
      );
      check(
        "no notice after an upgrade made the cached check stale, and it is due again",
        mod.updateNotice(checked(a, a), b) === undefined &&
          mod.updateDue(checked(a, a), b, Date.now()) === true &&
          mod.updateDue(checked(b, b), b, Date.now()) === false,
      );
    }

    // ux fonts: your word, what an SSH client sends, and local evidence.
    {
      check(
        "Nerd Font names are recognized",
        mod.isNerdFontName("MesloLGS NF Regular (TrueType)") &&
          mod.isNerdFontName("CaskaydiaCove Nerd Font Mono") &&
          !mod.isNerdFontName("Cascadia Code") &&
          !mod.isNerdFontName("Consolas"),
      );
      check(
        "terminalFace reads Windows Terminal settings, comments and all",
        mod.terminalFace(
          '{ // fonts\n "profiles": { "defaults": { "font": { "face": "MesloLGS NF" } } } }',
        ) === "MesloLGS NF" &&
          mod.terminalFace(
            '{"profiles":{"defaults":{"fontFace":"Consolas"}}}',
          ) === "Consolas" &&
          mod.terminalFace("{}") === undefined,
      );
      const win = (fonts: string[], settings: string) =>
        mod.windowsFontEvidence(JSON.stringify({ fonts, settings })).kind;
      check(
        "Windows evidence: none, wrong face, right face, unreadable",
        win(["Consolas (TrueType)"], "") === "no" &&
          win(["MesloLGS NF Regular (TrueType)"], '{"face":"Consolas"}') ===
            "no" &&
          win(["MesloLGS NF Regular (TrueType)"], '{"face":"MesloLGS NF"}') ===
            "yes" &&
          win(["MesloLGS NF Regular (TrueType)"], "") === "yes" &&
          mod.windowsFontEvidence("garbage").kind === "unknown",
      );
      const fh = join(root, "fonts-home");
      await mkdir(fh);
      const fe = baseEnv(fh);
      const f0 = cli(["ux", "fonts"], undefined, fe);
      check(
        "ux fonts starts as no or unknown, never installed",
        f0.code === 0 && !f0.out.includes("Nerd Font: installed"),
        f0.out + f0.err,
      );
      const sshEnv = {
        ...fe,
        SSH_CONNECTION: "203.0.113.9 50000 192.0.2.1 22",
      };
      const d0 = cli(["doctor", "--json"], undefined, sshEnv);
      const fontRow = (r: Result) =>
        (
          JSON.parse(r.out).checks as {
            check: string;
            status: string;
            detail: string;
          }[]
        ).find((c) => c.check === "fonts");
      check(
        "over SSH with no answer, doctor says fonts are unknown",
        fontRow(d0)?.detail.startsWith("Nerd Font unknown") === true,
        d0.out,
      );
      check(
        "an SSH client's LC_WORKSHOP_FONTS is believed",
        fontRow(
          cli(["doctor", "--json"], undefined, {
            ...sshEnv,
            LC_WORKSHOP_FONTS: "installed",
          }),
        )?.status === "ok",
      );
      const s1 = cli(["ux", "fonts", "installed"], undefined, fe);
      check(
        "ux fonts installed records it",
        s1.code === 0 && s1.out.includes("Recorded"),
        s1.out + s1.err,
      );
      const s2 = cli(["ux", "fonts", "installed"], undefined, fe);
      check(
        "ux fonts installed again changes nothing",
        s2.out.includes("No changes needed"),
        s2.out,
      );
      check(
        "doctor then shows fonts ok, because you said so",
        fontRow(cli(["doctor", "--json"], undefined, fe))?.status === "ok",
      );
      const st = JSON.parse(
        await readFile(join(fh, ".local/state/workshop/state.json"), "utf8"),
      );
      check(
        "state.json holds the typed answer",
        st.fonts?.kind === "installed" && st.version === 1,
        JSON.stringify(st),
      );
      const sh1 = cli(["shell", "bash"], undefined, fe);
      check(
        "shell init exports LC_WORKSHOP_FONTS only after you said so",
        sh1.out.includes("LC_WORKSHOP_FONTS") &&
          !cli(
            ["shell", "bash"],
            undefined,
            baseEnv(join(root, "fonts-home-2")),
          ).out.includes("LC_WORKSHOP_FONTS"),
      );
      const m = cli(["ux", "fonts", "missing"], undefined, fe);
      check(
        "ux fonts missing flips it and doctor warns with the install command",
        m.code === 0 &&
          fontRow(cli(["doctor", "--json"], undefined, fe))?.status ===
            "warn" &&
          cli(["doctor"], undefined, fe).out.includes(
            "oh-my-posh font install",
          ),
      );
      const r1 = cli(["ux", "fonts", "reset"], undefined, fe);
      const r2 = cli(["ux", "fonts", "reset"], undefined, fe);
      check(
        "ux fonts reset forgets, and twice is a no-op",
        r1.code === 0 && r2.out.includes("No changes needed"),
        r1.out + r2.out,
      );
      check(
        "ux fonts install prints the command without doing anything",
        cli(["ux", "fonts", "install"], undefined, fe).out.includes(
          "oh-my-posh font install Meslo",
        ),
      );
    }

    // Git checkout registry against a local fixture.
    const src = join(root, "fixture-src");
    await mkdir(src);
    sh(["git", "init", "--quiet"], src);
    await writeFile(join(src, "README.md"), "fixture\n");
    sh(["git", "add", "."], src);
    sh(["git", "commit", "--quiet", "-m", "first"], src);
    const bare = join(root, "fixture.git");
    sh(["git", "clone", "--quiet", "--bare", src, bare]);
    sh(["git", "remote", "add", "origin", bare], src);
    const g1 = cli(["git", "add", bare]);
    check(
      "git add registers and clones",
      g1.code === 0 && g1.out.includes("Registered"),
      g1.out + g1.err,
    );
    const g2 = cli(["git", "add", bare]);
    check(
      "git add again is a no-op",
      g2.code === 0 &&
        g2.out.includes("already registered") &&
        g2.out.includes("present"),
      g2.out + g2.err,
    );
    // An existing checkout added by path is registered where it is, never cloned again.
    const g3 = cli(["git", "add", src]);
    check(
      "git add PATH takes the source from origin and clones nothing",
      g3.code === 0 &&
        g3.out.includes("already registered") &&
        !existsSync(join(home, "workspaces", "local", "fixture-src")),
      g3.out + g3.err,
    );
    const lone = join(root, "lone-checkout");
    await mkdir(lone);
    sh(["git", "init", "--quiet"], lone);
    sh(
      [
        "git",
        "-c",
        "user.email=t@example.invalid",
        "-c",
        "user.name=t",
        "commit",
        "--quiet",
        "--allow-empty",
        "-m",
        "first",
      ],
      lone,
    );
    const g4 = cli(["git", "add", lone]);
    check(
      "git add PATH registers an existing checkout in place",
      g4.code === 0 &&
        g4.out.includes("Registered") &&
        !existsSync(join(home, "workspaces", "local", "lone-checkout")) &&
        cli(["git", "path", "lone-checkout"]).out.trim() === lone,
      g4.out + g4.err,
    );
    cli(["git", "remove", "lone-checkout"]);
    const dot = cli(["git", "add", "--no-clone", "example/.github"]);
    check(
      "git add accepts the .github repository name",
      dot.code === 0 && dot.out.includes("Registered .github"),
      dot.out + dot.err,
    );
    check(
      "git add still rejects . and .. as names",
      cli(["git", "add", "--no-clone", "--name", "..", "example/x"]).code !== 0,
    );
    cli(["git", "remove", ".github"]);
    const expected = join(home, "workspaces", "local", "fixture");
    check(
      "git path follows $WORKSPACES_HOME/local/<name>",
      cli(["git", "path", "fixture"]).out.trim() === expected,
    );
    const list = json<Array<{ name: string; state: string }>>(
      cli(["git", "list", "--json"]),
    );
    check(
      "git list shows a clean checkout",
      list?.find((r) => r.name === "fixture")?.state === "clean",
    );
    check(
      "shah/workshop is registered by default under github.com/shah/workshop",
      list?.find((r) => r.name === "workshop")?.state === "missing" &&
        cli(["git", "path", "workshop"]).out.trim() ===
          join(home, "workspaces", "github.com", "shah", "workshop"),
    );
    check(
      "git clone twice is safe",
      cli(["git", "clone", "fixture"]).code === 0 &&
        cli(["git", "clone", "fixture"]).out.includes("present"),
    );
    await writeFile(join(src, "NEXT.md"), "second\n");
    sh(["git", "add", "."], src);
    sh(["git", "commit", "--quiet", "-m", "second"], src);
    sh(["git", "push", "--quiet", "origin", "main"], src);
    const u1 = cli(["git", "update", "--all"]);
    check(
      "git update fast-forwards",
      u1.code === 0 && u1.out.includes("fast-forwarded"),
      u1.out + u1.err,
    );
    const u2 = cli(["git", "update", "--all"]);
    check(
      "git update again is up to date",
      u2.code === 0 && u2.out.includes("already up to date"),
      u2.out + u2.err,
    );
    const gh = cli(["git", "add", "acme/tools", "--no-clone"]);
    check(
      "owner/repo maps to <host>/<owner>/<repo>",
      gh.code === 0 &&
        cli(["git", "path", "tools"]).out.trim() ===
          join(home, "workspaces", "github.com", "acme", "tools"),
      gh.out + gh.err,
    );
    // git adopt: unregistered checkouts under the root are found and registered.
    const found = join(home, "workspaces", "github.com", "acme", "found");
    await mkdir(found, { recursive: true });
    sh(["git", "init", "--quiet", found], root);
    sh(
      [
        "git",
        "-C",
        found,
        "remote",
        "add",
        "origin",
        "https://github.com/acme/found.git",
      ],
      root,
    );
    const noAsk = cli(["git", "adopt"]);
    check(
      "git adopt without a terminal or --yes refuses instead of guessing",
      noAsk.code !== 0 && (noAsk.out + noAsk.err).includes("--yes"),
      noAsk.out + noAsk.err,
    );
    const adopt = cli(["git", "adopt", "--yes"]);
    check(
      "git adopt --yes registers an unregistered checkout at its default path",
      adopt.code === 0 &&
        cli(["git", "path", "found"]).out.trim() === found &&
        adopt.out.includes("Adopted"),
      adopt.out + adopt.err,
    );
    const adoptAgain = cli(["git", "adopt"]);
    check(
      "git adopt again finds nothing to do",
      adoptAgain.code === 0 && adoptAgain.out.includes("Nothing to adopt"),
      adoptAgain.out + adoptAgain.err,
    );
    // Leave the registry as it was: a registered checkout makes the next apply teach zoxide about it.
    cli(["git", "remove", "found"]);
    if (process.platform !== "win32") {
      // git browse: a stand-in gh (the host CLI, not mise) answers the listing calls.
      const fakeBin = join(root, "fake-gh");
      await mkdir(fakeBin, { recursive: true });
      await writeFile(
        join(fakeBin, "gh"),
        `#!/bin/sh
case "$*" in
  *orgs/acme/repos*) printf '[{"full_name":"acme/new","clone_url":"https://github.com/acme/new.git","archived":false,"fork":false},{"full_name":"acme/old","clone_url":"https://github.com/acme/old.git","archived":true,"fork":false}]\\n';;
  *) exit 1;;
esac
`,
        { mode: 0o755 },
      );
      const withGh = { ...env, PATH: `${fakeBin}:${env["PATH"] ?? ""}` };
      const browseJson = json<Array<{ path: string }>>(
        cli(
          ["git", "browse", "--host", "github", "--owner", "acme", "--json"],
          undefined,
          withGh,
        ),
      );
      check(
        "git browse lists what gh reports, without archived repositories",
        browseJson?.map((r) => r.path).join() === "acme/new",
      );
      const browseYes = cli(
        ["git", "browse", "--host", "github", "--owner", "acme", "--yes"],
        undefined,
        withGh,
      );
      check(
        "git browse --yes --owner registers without cloning",
        browseYes.code === 0 &&
          cli(["git", "path", "new"]).out.trim() ===
            join(home, "workspaces", "github.com", "acme", "new"),
        browseYes.out + browseYes.err,
      );
      check(
        "git browse --yes without --owner refuses",
        cli(["git", "browse", "--host", "github", "--yes"], undefined, withGh)
          .code !== 0,
      );
      cli(["git", "remove", "new"]);
    }
    const withRoot = cli(["git", "path", "tools"], undefined, {
      ...env,
      WORKSPACES_HOME: join(root, "elsewhere"),
    });
    check(
      "$WORKSPACES_HOME overrides the root",
      withRoot.out.trim() ===
        join(root, "elsewhere", "github.com", "acme", "tools"),
    );
    check(
      "git remove",
      cli(["git", "remove", "fixture"]).out.includes("Removed"),
    );
    check(
      "git remove again is a no-op",
      cli(["git", "remove", "fixture"]).out.includes("not registered"),
    );
    const builtIn = cli(["git", "remove", "workshop"]);
    check(
      "git remove refuses the built-in shah/workshop entry",
      builtIn.code !== 0 && (builtIn.out + builtIn.err).includes("built in"),
      builtIn.out + builtIn.err,
    );
    check(
      "apply after git changes still has no changes",
      cli(["apply", "--yes"]).out.includes("No changes needed."),
    );

    // profile.d: selectors, typed merge, hooks, explain, retirement.
    const factsFile = async (name: string, facts: Record<string, unknown>) => {
      const path = join(root, `facts-${name}.json`);
      await writeFile(path, JSON.stringify(facts));
      return path;
    };
    const machines: Record<
      string,
      {
        facts: Record<string, unknown>;
        expect: string[];
        shell: string;
        has: string[];
        lacks?: string[];
      }
    > = {
      fedora: {
        facts: {
          platform: "linux",
          distro: ["fedora"],
          omarchy: false,
          hostname: "f",
          machine: "0000000000000001",
          commands: [],
        },
        expect: ["20-fedora"],
        shell: "bash",
        has: ["dnfu"],
      },
      omarchy: {
        facts: {
          platform: "linux",
          distro: ["arch"],
          omarchy: true,
          hostname: "o",
          machine: "0000000000000004",
          commands: [],
        },
        expect: ["10-omarchy"],
        shell: "zsh",
        has: [join(home, "Work")],
      },
      macos: {
        facts: {
          platform: "macos",
          distro: [],
          omarchy: false,
          hostname: "m",
          machine: "0000000000000005",
          commands: [],
        },
        expect: ["30-macos"],
        shell: "zsh",
        has: ["/opt/homebrew/bin"],
      },
      wsl: {
        facts: {
          platform: "wsl",
          distro: ["ubuntu", "debian"],
          omarchy: false,
          hostname: "w",
          machine: "0000000000000006",
          commands: [],
        },
        expect: ["30-wsl"],
        shell: "bash",
        has: ["clip.exe"],
      },
      windows: {
        facts: {
          platform: "windows",
          distro: [],
          omarchy: false,
          hostname: "win",
          machine: "0000000000000007",
          commands: [],
        },
        expect: ["30-windows"],
        shell: "pwsh",
        has: ["Get-Command"],
      },
    };
    for (const [name, m] of Object.entries(machines)) {
      const e = { ...env, WORKSHOP_FACTS: await factsFile(name, m.facts) };
      const explain = json<{
        profiles: Array<{ id: string; origin: string; matched: boolean }>;
      }>(cli(["plan", "--explain", "--json"], undefined, e));
      const matched = (explain?.profiles ?? [])
        .filter((p) => p.matched && p.origin === "repo")
        .map((p) => p.id);
      check(
        `profile.d on ${name}: matches ${m.expect.join(", ") || "nothing"}`,
        JSON.stringify(matched) === JSON.stringify(m.expect),
        JSON.stringify(matched),
      );
      const out = cli(["shell", m.shell], undefined, e).out;
      check(
        `profile.d on ${name}: ${m.shell} init reflects it`,
        m.has.every((x) => out.includes(x)) &&
          (m.lacks ?? []).every((x) => !out.includes(x)),
        out,
      );
    }
    const winBash = cli(["shell", "bash"], undefined, {
      ...env,
      WORKSHOP_FACTS: join(root, "facts-windows.json"),
    }).out;
    check(
      "pwsh-only alias stays out of bash",
      !winBash.includes("Get-Command"),
    );
    const viaAs = cli([
      "plan",
      "--explain",
      "--json",
      "--as",
      join(root, "facts-fedora.json"),
    ]);
    check(
      "plan --as previews another machine",
      viaAs.out.includes("20-fedora") && /"matched": true/.test(viaAs.out),
      viaAs.out + viaAs.err,
    );
    const who = json<{ platform: string; machine: string }>(
      cli(["whoami", "--json"]),
    );
    check(
      "whoami prints facts with a 16-hex fingerprint",
      !!who && /^([0-9a-f]{16}|unknown)$/.test(who.machine),
    );

    let repoHostname = false;
    try {
      mod.validateSelector({ kind: "hostname", is: "box" }, "repo");
    } catch {
      repoHostname = true;
    }
    let privateHostname = true;
    try {
      mod.validateSelector(
        { kind: "all", of: [{ kind: "hostname", is: "box" }] },
        "private",
      );
    } catch {
      privateHostname = false;
    }
    check(
      "hostname selectors are refused in the repo, allowed in private",
      repoHostname && privateHostname,
    );
    const merged = mod.mergeConfig(
      {
        path: ["a"],
        aliases: { x: "1", y: "1" },
        prompt: { kind: "none" },
        repositories: [{ name: "r", source: "one" }],
      },
      {
        path: ["a", "b"],
        aliases: { x: "2" },
        prompt: { kind: "oh-my-posh" },
        repositories: [{ name: "r", source: "two" }],
      },
    );
    check(
      "typed merge: lists join, records overlay, unions replace whole",
      JSON.stringify(merged.path) === '["a","b"]' &&
        merged.aliases.x === "2" &&
        merged.aliases.y === "1" &&
        JSON.stringify(merged.prompt) === '{"kind":"oh-my-posh"}' &&
        merged.repositories.length === 1 &&
        merged.repositories[0].source === "two",
    );

    if (process.platform !== "win32") {
      const pdir = join(home, ".config", "workshop", "profile.d");
      const write = async (file: string, text: string) => {
        await writeFile(join(pdir, file), text, { mode: 0o600 });
        await chmod(join(pdir, file), 0o600);
      };
      const hookLog = join(home, "hook.log");
      await write(
        "50-this-machine.ts",
        `import type { Contribution, Hook, Selector } from "../workshop.auto.d.ts";
export const selector = { kind: "hostname", is: "test-box" } satisfies Selector;
export const config = { aliases: { gs: "git status" } } satisfies Contribution;
export const hooks = [
  { kind: "file", path: "~/.config/demo/hello.txt", content: "hello\\n" },
  { kind: "block", path: "~/.bashrc", content: "export FROM_PROFILE=1" },
  {
    kind: "command",
    phase: "after-apply",
    run: ["sh", "-c", 'printf "%s|%s|%s\\\\n" "$PASSED" "$SETV" "\${NOT_PASSED-unset}" >> "$HOME/hook.log"; touch "$HOME/hook.done"'],
    unless: ["test", "-f", ${JSON.stringify(join(home, "hook.done"))}],
    env: { pass: ["PASSED"], set: { SETV: "literal" } },
  },
] satisfies Hook[];
`,
      );
      const box = {
        ...env,
        PASSED: "parent",
        NOT_PASSED: "leak",
        WORKSHOP_FACTS: await factsFile("box", {
          platform: "linux",
          distro: ["debian"],
          omarchy: false,
          hostname: "test-box.example.invalid",
          machine: "00000000000000aa",
          commands: [],
        }),
      };
      const h1 = cli(["apply", "--yes"], undefined, box);
      check("private profile hooks apply", h1.code === 0, h1.out + h1.err);
      const log1 = existsSync(hookLog) ? await readFile(hookLog, "utf8") : "";
      check(
        "command hook env: pass and set reach it; others don't",
        log1 === "parent|literal|unset\n",
        log1,
      );
      check(
        "file hook wrote its file",
        existsSync(join(home, ".config", "demo", "hello.txt")),
      );
      const rc = await readFile(join(home, ".bashrc"), "utf8");
      check(
        "block hook and startup block share ~/.bashrc",
        rc.includes("export FROM_PROFILE=1") &&
          rc.split("# >>> workshop profile 50-this-machine >>>").length === 2 &&
          rc.split("# >>> workshop shell >>>").length === 2,
        rc,
      );
      const h2 = cli(["apply", "--yes"], undefined, box);
      check(
        "second apply with hooks reports no changes",
        h2.out.includes("No changes needed."),
        h2.out + h2.err,
      );
      check(
        "command hook ran exactly once",
        (await readFile(hookLog, "utf8")) === log1,
      );
      const ex = json<{ overrides: Array<{ key: string; to: string }> }>(
        cli(["plan", "--explain", "--json"], undefined, box),
      );
      check(
        "explain shows the private profile overriding an alias",
        !!ex?.overrides.some(
          (o) => o.key === "aliases.gs" && o.to === "private:50-this-machine",
        ),
        JSON.stringify(ex?.overrides),
      );
      check(
        "other machines skip the hostname profile",
        !cli(["shell", "bash"], undefined, env).out.includes(
          "alias gs='git status'",
        ),
      );

      await write(
        "60-conflict.ts",
        `export const selector = { kind: "always" } as const;\nexport const hooks = [{ kind: "file", path: "~/.config/demo/hello.txt", content: "other" }] as const;\n`,
      );
      const clash = cli(["plan"], undefined, box);
      check(
        "two profiles writing one file stop plan",
        clash.code === 1 && clash.err.includes("already manages"),
        clash.out + clash.err,
      );
      await rm(join(pdir, "60-conflict.ts"));

      await write(
        "61-loop.ts",
        `export const selector = { kind: "always" } as const;\nexport const hooks = [{ kind: "command", phase: "before-apply", run: ["true"], unless: ["false"] }] as const;\n`,
      );
      const loop = cli(["apply", "--yes"], undefined, box);
      check(
        "a command hook that never converges fails apply",
        loop.code === 1 && loop.err.includes("still fails"),
        loop.out + loop.err,
      );
      await rm(join(pdir, "61-loop.ts"));

      await writeFile(
        join(pdir, "62-typo.ts"),
        `export const selector = { kind: "always" } as const;\nexport const hookz = [];\n`,
        { mode: 0o600 },
      );
      check(
        "an unknown profile export is an error",
        cli(["plan"], undefined, box).err.includes("hookz"),
      );
      await rm(join(pdir, "62-typo.ts"));

      await writeFile(
        join(pdir, "63-open.ts"),
        `export const selector = { kind: "always" } as const;\n`,
        { mode: 0o666 },
      );
      await chmod(join(pdir, "63-open.ts"), 0o666);
      check(
        "a group- or world-writable private profile is refused",
        cli(["plan"], undefined, box).err.includes("writable"),
      );
      await rm(join(pdir, "63-open.ts"));
      check(
        "apply after removing test profiles is clean",
        cli(["apply", "--yes"], undefined, box).out.includes(
          "No changes needed.",
        ),
      );
      await rm(join(pdir, "50-this-machine.ts"));
    }

    const retired = join(
      home,
      ".local",
      "share",
      "workshop",
      "profile.d",
      "99-retired.ts",
    );
    await writeFile(
      retired,
      `export const selector = { kind: "always" } as const;\n`,
    );
    const r1 = cli(["apply", "--yes"]);
    check(
      "a repo profile no longer shipped is removed",
      r1.code === 0 && !existsSync(retired),
      r1.out + r1.err,
    );
    check(
      "and the next apply is clean",
      cli(["apply", "--yes"]).out.includes("No changes needed."),
    );

    // doctor never installs; it only reports.
    const doc = json<{ checks: unknown[]; advice: string[] }>(
      cli(["doctor", "--json"]),
    );
    check("doctor reports checks", !!doc && doc.checks.length > 0);
    const docChecks =
      (doc as { checks?: Array<{ check: string; version?: string }> })
        ?.checks ?? [];
    check(
      "doctor reports a version for every tool it finds",
      ["bun", "git"].every((t) =>
        /^\d+(\.\d+)+$/.test(
          docChecks.find((c) => c.check === t)?.version ?? "",
        ),
      ),
      JSON.stringify(docChecks),
    );
    check(
      "parseVersion reads common --version formats",
      mod.parseVersion("git version 2.47.3") === "2.47.3" &&
        mod.parseVersion("jq-1.7.1") === "1.7.1" &&
        mod.parseVersion(
          "socat by Gerhard Rieger\nsocat version 1.8.0.3 on Jan",
        ) === "1.8.0.3" &&
        mod.parseVersion("0.60 (debian)") === "0.60",
    );

    // bootstrap.sh from this checkout, twice, in a fresh HOME.
    if (process.platform !== "win32" && Bun.which("sh")) {
      const bootHome = join(root, "boot-home");
      await mkdir(bootHome);
      const bootEnv = baseEnv(bootHome);
      const b1 = sh(
        ["sh", join(workshop, "..", "install", "bootstrap.sh")],
        root,
        bootEnv,
      );
      check(
        "bootstrap.sh (local) installs",
        b1.code === 0 &&
          existsSync(join(bootHome, ".local", "bin", "workshop")),
        b1.out + b1.err,
      );
      const b2 = sh(
        ["sh", join(workshop, "..", "install", "bootstrap.sh")],
        root,
        bootEnv,
      );
      check(
        "bootstrap.sh (local) again reports no changes",
        b2.code === 0 && b2.out.includes("No changes needed."),
        b2.out + b2.err,
      );
      const viaLauncher = sh(
        [join(bootHome, ".local", "bin", "workshop"), "plan", "--json"],
        root,
        bootEnv,
      );
      check(
        "installed launcher runs and plans nothing",
        viaLauncher.code === 0 && viaLauncher.out.trim() === "[]",
        viaLauncher.out + viaLauncher.err,
      );
    }

    // F3, F4: doctor's read-only warnings about the PowerShell profile.
    check(
      "a profile inside OneDrive is recognised, others are not",
      mod.oneDriveFolder(
        "C:\\Users\\me\\OneDrive\\Documents\\PowerShell\\profile.ps1",
      ) === "C:\\Users\\me\\OneDrive" &&
        mod.oneDriveFolder("/home/me/OneDrive - Work/x/profile.ps1") ===
          "/home/me/OneDrive - Work" &&
        mod.oneDriveFolder("/home/me/.config/powershell/profile.ps1") ===
          undefined,
    );
    check(
      "a prompt started in a later profile is found, comments are not",
      mod.promptInitLine(
        "# oh-my-posh init pwsh\nSet-Alias a b\noh-my-posh init pwsh --config x | Invoke-Expression\n",
      ) === 3 &&
        mod.promptInitLine(
          "Invoke-Expression (& starship init powershell)\n",
        ) === 1 &&
        mod.promptInitLine("# starship init\nGet-Date\n") === undefined,
    );

    // pwsh on Windows keeps its profile under Documents, not $XDG_CONFIG_HOME, so this
    // fixture only models Linux and macOS; the Windows case is checked on a real Windows machine.
    if (Bun.which("pwsh") && process.platform !== "win32") {
      const syncHome = join(root, "onedrive-home");
      const syncConfig = join(syncHome, "OneDrive", "config");
      const profiles = join(syncConfig, "powershell");
      await mkdir(profiles, { recursive: true });
      await writeFile(
        join(profiles, "Microsoft.PowerShell_profile.ps1"),
        "Get-Date | Out-Null\noh-my-posh init pwsh --config x.json | Invoke-Expression\n",
      );
      const syncEnv = {
        ...baseEnv(syncHome),
        XDG_CONFIG_HOME: syncConfig,
      };
      const d = cli(["doctor", "--json"], undefined, syncEnv);
      check(
        "doctor warns about a OneDrive profile and a competing prompt (real pwsh)",
        d.out.includes("is inside OneDrive") &&
          d.out.includes("starts its own prompt"),
        JSON.stringify({
          direct: await mod.pwshPromptConflict(mod.makeContext(syncEnv)),
          files: readdirSync(profiles),
          content: await readFile(
            join(profiles, "Microsoft.PowerShell_profile.ps1"),
            "utf8",
          ),
          err: d.err,
        }),
      );
    }
    // F1: Bun already present, mise not on PATH: the bootstrap still installs its pinned mise.
    if (process.platform !== "win32" && Bun.which("sh")) {
      const noMiseHome = join(root, "boot-nomise");
      await mkdir(noMiseHome);
      const withBun = baseEnv(noMiseHome);
      const miseDir = dirname(realMise);
      const kept = (withBun["PATH"] ?? "")
        .split(delimiter)
        .filter((d) => d !== miseDir && !existsSync(join(d, "mise")));
      const noMise = { ...withBun, PATH: kept.join(delimiter) };
      if (!Bun.which("mise", { PATH: noMise["PATH"] ?? "" })) {
        const bunHere = join(noMiseHome, "bunbin");
        await mkdir(bunHere);
        await symlink(process.execPath, join(bunHere, "bun"));
        const env1 = {
          ...noMise,
          PATH: `${bunHere}${delimiter}${noMise["PATH"]}`,
        };
        const r = sh(
          ["sh", join(workshop, "..", "install", "bootstrap.sh")],
          root,
          env1,
        );
        check(
          "bootstrap.sh installs its pinned mise even when Bun is already present",
          existsSync(
            join(noMiseHome, ".local", "share", "workshop", "bin", "mise"),
          ),
          r.out + r.err,
        );
      }
    }
    check(
      "mise advice names the bootstrap, never a package manager",
      mod.miseAdvice("windows").includes("bootstrap.ps1") &&
        mod.miseAdvice("linux").includes("bootstrap.sh") &&
        !mod.miseAdvice("linux").includes("winget"),
    );

    // bootstrap.ps1 from this checkout, twice, in a fresh HOME (PowerShell 7 on any OS).
    if (Bun.which("pwsh")) {
      const psHome = join(root, "ps-home");
      await mkdir(psHome);
      const psEnv = baseEnv(psHome);
      const ps1 = join(workshop, "..", "install", "bootstrap.ps1");
      const p1 = sh(["pwsh", "-NoProfile", "-File", ps1], root, psEnv);
      check(
        "bootstrap.ps1 (local) installs",
        p1.code === 0 && existsSync(join(psHome, ".local", "bin", "workshop")),
        p1.out + p1.err,
      );
      const p2 = sh(["pwsh", "-NoProfile", "-File", ps1], root, psEnv);
      check(
        "bootstrap.ps1 (local) again reports no changes",
        p2.code === 0 && p2.out.includes("No changes needed."),
        p2.out + p2.err,
      );
      if (remote) {
        const url = `https://raw.githubusercontent.com/shah/workshop/${remote}/install/bootstrap.ps1`;
        const psRemoteHome = join(root, "ps-remote-home");
        await mkdir(psRemoteHome);
        const e = {
          ...baseEnv(psRemoteHome),
          WORKSHOP_REF: remote,
        };
        const iex = ["pwsh", "-NoProfile", "-Command", `irm '${url}' | iex`];
        const q1 = sh(iex, root, e);
        check(
          `bootstrap.ps1 via irm | iex (${remote}) installs`,
          q1.code === 0,
          q1.out + q1.err,
        );
        const q2 = sh(iex, root, e);
        check(
          `bootstrap.ps1 via irm | iex (${remote}) again reports no changes`,
          q2.code === 0 && q2.out.includes("No changes needed."),
          q2.out + q2.err,
        );
      }
    }

    // Optional: install from GitHub at a ref, twice, then update --check.
    if (remote && process.platform !== "win32") {
      const remoteHome = join(root, "remote-home");
      await mkdir(remoteHome);
      const remoteEnv = {
        ...baseEnv(remoteHome),
        WORKSHOP_REF: remote,
      };
      const url = `https://raw.githubusercontent.com/shah/workshop/${remote}/install/bootstrap.sh`;
      const fetchBoot = async () => {
        const text = await (await fetch(url)).text();
        const path = join(root, "remote-bootstrap.sh");
        await writeFile(path, text);
        return path;
      };
      const path = await fetchBoot();
      const r1 = sh(["sh", "-c", `sh < "${path}"`], root, remoteEnv);
      check(
        `bootstrap.sh from GitHub (${remote}) installs`,
        r1.code === 0,
        r1.out + r1.err,
      );
      const r2 = sh(["sh", "-c", `sh < "${path}"`], root, remoteEnv);
      check(
        `bootstrap.sh from GitHub (${remote}) again reports no changes`,
        r2.code === 0 && r2.out.includes("No changes needed."),
        r2.out + r2.err,
      );
      const up = sh(
        [
          join(remoteHome, ".local", "bin", "workshop"),
          "update",
          "--check",
          "--ref",
          remote,
        ],
        root,
        remoteEnv,
      );
      check(
        "update --check right after install is up to date",
        up.code === 0 && up.out.includes("Up to date"),
        up.out + up.err,
      );
      const checkout = join(
        remoteHome,
        "workspaces",
        "github.com",
        "shah",
        "workshop",
      );
      check(
        `bootstrap.sh from GitHub (${remote}) clones shah/workshop into the workspaces root`,
        existsSync(join(checkout, "src", "workshop.ts")) &&
          sh(["git", "-C", checkout, "status", "--porcelain"]).out === "",
        r1.out + r1.err,
      );
    }

    // The generated documents and the ontology are current, when run from a repository checkout.
    const generator = join(workshop, "..", "tools", "gen.ts");
    if (existsSync(generator)) {
      const o = sh([bun, "--no-env-file", generator, "--check"]);
      check("generated files are current", o.code === 0, o.out + o.err);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  console.log(failures ? `${failures} check(s) failed.` : "All checks passed.");
  return failures ? 1 : 0;
}
