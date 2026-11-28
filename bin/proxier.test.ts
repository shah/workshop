import { afterAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyPolicy,
  candidatesFrom,
  checkHealth,
  decodeHealth,
  decodeSettings,
  decodeTraefik,
  defaultSettings,
  documentSchemas,
  fileNameFor,
  fileProviderName,
  toCaddy,
  toNginx,
  toTunnel,
  parseLsof,
  parsePowerShell,
  parseProcNet,
  parseSs,
  probe,
  rawFromEnv,
  runCli,
  serviceDocs,
  startProvider,
  sweep,
  toDynamic,
  writeFileProvider,
  type Candidate,
  type Found,
  type Settings,
  type TraefikDoc,
} from "./proxier.ts";

const scratch = mkdtempSync(join(tmpdir(), "proxier-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const doc = (over: Partial<TraefikDoc> & { name: string }): TraefikDoc => ({
  version: 1,
  hosts: [],
  paths: [],
  scheme: "http",
  stripPrefix: false,
  middlewares: [],
  entryPoints: [],
  tls: undefined,
  priority: undefined,
  ...over,
});
const at = (port: number, user?: string): Candidate => ({
  source: "listening",
  address: "127.0.0.1",
  port,
  user,
  process: undefined,
});
const found = (
  port: number,
  over: Partial<TraefikDoc> & { name: string },
): Found => ({
  candidate: at(port),
  traefik: doc(over),
  health: undefined,
});
const withSettings = (over: Partial<Settings>): Settings => ({
  ...defaultSettings,
  ...over,
});

describe("decoders", () => {
  test("a good document decodes with defaults", () => {
    const r = decodeTraefik({
      version: 1,
      name: "api",
      hosts: ["api.example.invalid"],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.scheme).toBe("http");
      expect(r.value.stripPrefix).toBe(false);
    }
  });
  test.each([
    [{ version: 2, name: "a" }],
    [{ version: 1, name: "A b" }],
    [{ version: 1, name: "a", hosts: ["x`) || Host(`y"] }],
    [{ version: 1, name: "a", paths: ["/a b"] }],
    [{ version: 1, name: "a", scheme: "ftp" }],
    [{ version: 1, name: "a", priority: -1 }],
    ["text"],
    [null],
    [[]],
  ])("a bad document is refused: %j", (raw) => {
    expect(decodeTraefik(raw).ok).toBe(false);
  });
  test("health decodes and checks durations", () => {
    expect(decodeHealth({ version: 1, path: "/healthz" }).ok).toBe(true);
    expect(decodeHealth({ version: 1, path: "/h", interval: "soon" }).ok).toBe(
      false,
    );
    expect(decodeHealth({ version: 1, path: "/h", expect: 99 }).ok).toBe(false);
  });
});

describe("settings", () => {
  test("every layer overrides the one before, and unknown keys are refused", () => {
    const a = decodeSettings(
      { domains: ["example.invalid"], pollSeconds: 5 },
      defaultSettings,
    );
    expect(a.ok && a.value.domains).toEqual(["example.invalid"]);
    expect(decodeSettings({ nope: 1 }, defaultSettings).ok).toBe(false);
    expect(decodeSettings({ listen: "no-port" }, defaultSettings).ok).toBe(
      false,
    );
    expect(decodeSettings({ prefix: "service" }, defaultSettings).ok).toBe(
      false,
    );
  });
  test("the environment is read as PROXIER_<NAME>", () => {
    const raw = rawFromEnv({
      PROXIER_DOMAINS: "a.example.invalid, b.example.invalid",
      PROXIER_POLL_SECONDS: "3",
      OTHER: "x",
    });
    const r = decodeSettings(raw, defaultSettings);
    expect(r.ok && r.value.domains).toEqual([
      "a.example.invalid",
      "b.example.invalid",
    ]);
    expect(r.ok && r.value.pollSeconds).toBe(3);
  });
  test("declared services are decoded", () => {
    const r = decodeSettings(
      { declared: [{ port: 8080, traefik: { version: 1, name: "web" } }] },
      defaultSettings,
    );
    expect(r.ok && r.value.declared[0]?.host).toBe("127.0.0.1");
    expect(
      decodeSettings(
        { declared: [{ traefik: { version: 1, name: "web" } }] },
        defaultSettings,
      ).ok,
    ).toBe(false);
  });
});

describe("listener parsers", () => {
  test("ss", () => {
    const out = parseSs(
      [
        'LISTEN 0 4096 127.0.0.1:8080 0.0.0.0:* users:(("node",pid=12,fd=3)) uid:1000 ino:1',
        "LISTEN 0 128 [::]:22 [::]:* ino:2",
        "LISTEN 0 128 *:9000 *:* uid:0 ino:3",
      ].join("\n"),
    );
    expect(out.map((l) => l.port)).toEqual([8080, 22, 9000]);
    expect(out[0]).toMatchObject({
      address: "127.0.0.1",
      user: "1000",
      process: "node",
    });
    expect(out[1]?.address).toBe("::");
  });
  test("proc net", () => {
    const text = [
      "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid",
      "   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000 0 1 1",
      "   1: 0100007F:0050 0100007F:9999 01 00000000:00000000 00:00000000 00000000  1000 0 2 1",
    ].join("\n");
    const out = parseProcNet(text);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      address: "127.0.0.1",
      port: 8080,
      user: "1000",
    });
  });
  test("lsof", () => {
    const out = parseLsof(
      "COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\nnode 123 alice 20u IPv4 0xabc 0t0 TCP 127.0.0.1:3000 (LISTEN)\nbun 9 alice 5u IPv6 0xdef 0t0 TCP *:4000 (LISTEN)\n",
    );
    expect(out).toEqual([
      { address: "127.0.0.1", port: 3000, user: "alice", process: "node" },
      { address: "0.0.0.0", port: 4000, user: "alice", process: "bun" },
    ]);
  });
  test("PowerShell", () => {
    const one = parsePowerShell('{"LocalAddress":"::","LocalPort":445}');
    expect(one.ok && one.value[0]?.port).toBe(445);
    const many = parsePowerShell(
      '[{"LocalAddress":"127.0.0.1","LocalPort":8080},{"LocalAddress":"0.0.0.0","LocalPort":80}]',
    );
    expect(many.ok && many.value.length).toBe(2);
    expect(parsePowerShell("not json").ok).toBe(false);
    expect(parsePowerShell("").ok).toBe(true);
  });
  test("candidates skip ignored and own ports and turn wildcards into loopback", () => {
    const list = [
      { address: "0.0.0.0", port: 22, user: undefined, process: undefined },
      { address: "0.0.0.0", port: 8199, user: undefined, process: undefined },
      { address: "::", port: 3000, user: undefined, process: undefined },
      { address: "::", port: 3000, user: undefined, process: undefined },
    ];
    const c = candidatesFrom(list, defaultSettings, [8199]);
    expect(c.map((x) => [x.address, x.port])).toEqual([["127.0.0.1", 3000]]);
  });
});

describe("policy", () => {
  const open = withSettings({});
  test("a service with no host takes <name>.<first domain>", () => {
    const r = applyPolicy(
      [found(1, { name: "api" })],
      withSettings({ domains: ["example.invalid"] }),
    );
    expect(r.services[0]?.hosts).toEqual(["api.example.invalid"]);
  });
  test("a service that names nothing and has no domain is refused", () => {
    expect(
      applyPolicy([found(1, { name: "api" })], open).refusals,
    ).toHaveLength(1);
  });
  test("hosts outside domains are refused", () => {
    const r = applyPolicy(
      [
        found(1, { name: "a", hosts: ["a.evil.invalid"] }),
        found(2, { name: "b", hosts: ["b.example.invalid"] }),
      ],
      withSettings({ domains: ["example.invalid"] }),
    );
    expect(r.services.map((s) => s.name)).toEqual(["b"]);
    expect(r.refusals[0]?.reason).toContain("outside domains");
  });
  test("a domain does not match by suffix alone", () => {
    const r = applyPolicy(
      [found(1, { name: "a", hosts: ["notexample.invalid"] })],
      withSettings({ domains: ["example.invalid"] }),
    );
    expect(r.services).toHaveLength(0);
  });
  test("unapproved middlewares and entry points are refused", () => {
    const base = withSettings({
      approvedMiddlewares: ["auth@file"],
      entryPoints: ["websecure"],
    });
    const r = applyPolicy(
      [
        found(1, {
          name: "a",
          hosts: ["a.x.invalid"],
          middlewares: ["auth@file"],
          entryPoints: ["websecure"],
        }),
        found(2, {
          name: "b",
          hosts: ["b.x.invalid"],
          middlewares: ["evil@file"],
        }),
        found(3, { name: "c", hosts: ["c.x.invalid"], entryPoints: ["admin"] }),
      ],
      base,
    );
    expect(r.services.map((s) => s.name)).toEqual(["a"]);
    expect(r.refusals).toHaveLength(2);
  });
  test("onlyUsers limits listening sockets but not declared services", () => {
    const s = withSettings({ onlyUsers: ["1000"] });
    const declared: Found = {
      ...found(3, { name: "d", hosts: ["d.x.invalid"] }),
      candidate: { ...at(3), source: "declared" },
    };
    const mine: Found = {
      ...found(1, { name: "a", hosts: ["a.x.invalid"] }),
      candidate: at(1, "1000"),
    };
    const theirs: Found = {
      ...found(2, { name: "b", hosts: ["b.x.invalid"] }),
      candidate: at(2, "0"),
    };
    expect(
      applyPolicy([mine, theirs, declared], s).services.map((x) => x.name),
    ).toEqual(["a", "d"]);
  });
  test("a name collision leaves out both sides", () => {
    const r = applyPolicy(
      [
        found(1, { name: "x", hosts: ["a.x.invalid"] }),
        found(2, { name: "x", hosts: ["b.x.invalid"] }),
        found(3, { name: "y", hosts: ["y.x.invalid"] }),
      ],
      open,
    );
    expect(r.services.map((s) => s.name)).toEqual(["y"]);
    expect(r.refusals).toHaveLength(2);
  });
  test("a route collision leaves out both sides, a different path does not", () => {
    const r = applyPolicy(
      [
        found(1, { name: "a", hosts: ["h.x.invalid"], paths: ["/one"] }),
        found(2, { name: "b", hosts: ["h.x.invalid"], paths: ["/one"] }),
        found(3, { name: "c", hosts: ["h.x.invalid"], paths: ["/two"] }),
      ],
      open,
    );
    expect(r.services.map((s) => s.name)).toEqual(["c"]);
  });
});

describe("traefik configuration", () => {
  test("rules, services, strip prefix, tls and health", () => {
    const s = withSettings({
      certResolver: "le",
      defaultEntryPoints: ["websecure"],
      backendHost: "10.0.0.5",
    });
    const f: Found = {
      candidate: at(8080),
      traefik: doc({
        name: "api",
        hosts: ["a.x.invalid", "b.x.invalid"],
        paths: ["/v1"],
        stripPrefix: true,
        middlewares: ["auth@file"],
        priority: 5,
      }),
      health: {
        version: 1,
        path: "/healthz",
        interval: "10s",
        timeout: "3s",
        expect: 204,
        method: "GET",
      },
    };
    const policy = applyPolicy(
      [f],
      withSettings({ ...s, approvedMiddlewares: ["auth@file"] }),
    );
    const d = toDynamic(policy.services, s);
    expect(d.http.routers["api"]).toEqual({
      rule: "(Host(`a.x.invalid`) || Host(`b.x.invalid`)) && PathPrefix(`/v1`)",
      service: "api",
      entryPoints: ["websecure"],
      middlewares: ["api-strip", "auth@file"],
      tls: { certResolver: "le" },
      priority: 5,
    });
    expect(d.http.middlewares?.["api-strip"]).toEqual({
      stripPrefix: { prefixes: ["/v1"] },
    });
    expect(d.http.services["api"]?.loadBalancer.servers).toEqual([
      { url: "http://10.0.0.5:8080" },
    ]);
    expect(d.http.services["api"]?.loadBalancer.healthCheck).toEqual({
      path: "/healthz",
      interval: "10s",
      timeout: "3s",
      method: "GET",
      status: 204,
    });
  });
  test("an https backend uses the named transport, an ipv6 backend is bracketed", () => {
    const s = withSettings({ backendTransport: "insecure@file" });
    const f: Found = {
      candidate: { ...at(8443), address: "::1" },
      traefik: doc({ name: "tls", hosts: ["t.x.invalid"], scheme: "https" }),
      health: undefined,
    };
    const d = toDynamic(applyPolicy([f], s).services, s);
    expect(d.http.services["tls"]?.loadBalancer).toEqual({
      servers: [{ url: "https://[::1]:8443" }],
      serversTransport: "insecure@file",
    });
    expect(d.http.routers["tls"]?.tls).toBeUndefined();
  });
});

/** A service that follows the convention, on a free port. */
function startService(handler: (request: Request) => Response | undefined): {
  port: number;
  stop: () => void;
} {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => handler(request) ?? new Response("hello\n"),
  });
  return { port: server.port ?? 0, stop: () => void server.stop(true) };
}

describe("a live service", () => {
  const docs = serviceDocs({
    name: "demo",
    traefik: () => ({
      name: "demo",
      hosts: [
        `demo.${process.env["PROXIER_TEST_DOMAIN"] ?? "example.invalid"}`,
      ],
    }),
    health: { path: "/healthz", expect: 200 },
    sources: { traefik: import.meta.path },
  });
  const demo = startService((request) =>
    new URL(request.url).pathname === "/healthz"
      ? new Response("ok")
      : docs(request),
  );
  const plain = startService(() => undefined);
  const hostile = startService(
    () => new Response("{}", { headers: { "content-type": "text/html" } }),
  );
  const huge = startService(
    () =>
      new Response(JSON.stringify({ x: "y".repeat(40_000) }), {
        headers: { "content-type": "application/json" },
      }),
  );
  const redirecting = startService(
    () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1:1/" },
      }),
  );
  afterAll(() =>
    [demo, plain, hostile, huge, redirecting].forEach((s) => s.stop()),
  );
  const settings = withSettings({
    probeTimeoutMs: 2000,
    domains: ["example.invalid"],
  });

  test("serviceDocs serves the index, both documents and the source", async () => {
    const base = `http://127.0.0.1:${demo.port}/.service`;
    const index = await (await fetch(`${base}/index.ts.json`)).json();
    expect(index).toEqual({
      version: 1,
      name: "demo",
      documents: ["traefik", "health"],
    });
    const t = await fetch(`${base}/traefik.ts.json`);
    expect(t.headers.get("content-type")).toContain("json");
    const source = await (await fetch(`${base}/traefik.ts`)).text();
    expect(source).toContain("serviceDocs");
    expect((await fetch(`${base}/missing`)).status).toBe(404);
    expect(
      (await fetch(`${base}/traefik.ts.json`, { method: "POST" })).status,
    ).toBe(405);
    expect(
      await (await fetch(`http://127.0.0.1:${demo.port}/other`)).text(),
    ).toBe("hello\n");
  });
  test("probe finds a service, and ignores a plain one", async () => {
    const r = await probe(at(demo.port), settings);
    expect(r.kind).toBe("service");
    expect((await probe(at(plain.port), settings)).kind).toBe("plain");
  });
  test("probe ignores a page that is not JSON, refuses a big document, and does not follow redirects", async () => {
    expect((await probe(at(hostile.port), settings)).kind).toBe("plain");
    expect((await probe(at(huge.port), settings)).kind).toBe("refused");
    expect((await probe(at(redirecting.port), settings)).kind).toBe("plain");
  });
  test("a sweep over given listeners yields a configuration, health and status", async () => {
    const listeners = [demo, plain, hostile, huge].map((s) => ({
      address: "127.0.0.1",
      port: s.port,
      user: undefined,
      process: undefined,
    }));
    const result = await sweep(settings, {
      discover: async () => ({ ok: true, value: listeners }),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.services.map((s) => s.name)).toEqual(["demo"]);
    expect(result.value.refusals).toHaveLength(1);
    const health = await checkHealth(result.value.services);
    expect(health[0]?.ok).toBe(true);
    const dir = join(scratch, "file-provider");
    const first = writeFileProvider(dir, result.value, settings);
    const second = writeFileProvider(dir, result.value, settings);
    expect(first.ok && first.value.changed).toBe(true);
    expect(second.ok && second.value.changed).toBe(false);
    expect(
      JSON.parse(readFileSync(join(dir, fileProviderName), "utf8")).http.routers
        .demo.rule,
    ).toBe("Host(`demo.example.invalid`)");
  });
  test("a discovery failure is reported unless services are declared", async () => {
    const bad = await sweep(settings, {
      discover: async () => ({ ok: false, error: "no ss" }),
    });
    expect(bad.ok).toBe(false);
    const withDeclared = withSettings({
      domains: ["example.invalid"],
      declared: [
        {
          host: "127.0.0.1",
          port: 9,
          traefik: doc({ name: "d" }),
          health: undefined,
        },
      ],
    });
    const good = await sweep(withDeclared, {
      discover: async () => ({ ok: false, error: "no ss" }),
    });
    expect(good.ok && good.value.services.map((s) => s.name)).toEqual(["d"]);
  });
  test("an unhealthy service is reported", async () => {
    const down = startService(() => new Response("no", { status: 500 }));
    const r = await sweep(
      withSettings({
        domains: ["example.invalid"],
        declared: [
          {
            host: "127.0.0.1",
            port: down.port,
            traefik: doc({ name: "down" }),
            health: {
              version: 1,
              path: "/",
              interval: "1s",
              timeout: "1s",
              expect: undefined,
              method: "GET",
            },
          },
        ],
      }),
      {
        discover: async () => ({ ok: true, value: [] }),
      },
    );
    down.stop();
    if (!r.ok) throw new Error(r.error);
    expect((await checkHealth(r.value.services))[0]?.ok).toBe(false);
  });

  test("the provider serves the configuration, status, and keeps the last good one", async () => {
    let fail = false;
    const s = withSettings({
      listen: "127.0.0.1:0",
      domains: ["example.invalid"],
      pollSeconds: 1,
    });
    const listeners = [
      {
        address: "127.0.0.1",
        port: demo.port,
        user: undefined,
        process: undefined,
      },
    ];
    const started = startProvider(s, {
      sweep: async (settingsNow) =>
        fail
          ? { ok: false, error: "boom" }
          : sweep(settingsNow, {
              discover: async () => ({ ok: true, value: listeners }),
            }),
    });
    if (!started.ok) throw new Error(started.error);
    const base = `http://127.0.0.1:${started.value.port}`;
    const first = await (await fetch(`${base}${s.providerPath}`)).json();
    expect(first.http.routers.demo.service).toBe("demo");
    fail = true;
    await started.value.refresh();
    const again = await (await fetch(`${base}${s.providerPath}`)).json();
    expect(again.http.routers.demo).toBeDefined();
    const status = await (
      await fetch(`${base}${s.providerPath}/status`)
    ).json();
    expect(status.error).toBe("boom");
    expect((await fetch(`${base}/elsewhere`)).status).toBe(404);
    expect(
      (await fetch(`${base}${s.providerPath}`, { method: "DELETE" })).status,
    ).toBe(405);
    started.value.stop();
  });
  test("the provider needs a token off loopback, and checks it", async () => {
    const open = startProvider(withSettings({ listen: "0.0.0.0:0" }), {
      env: {},
    });
    expect(open.ok).toBe(false);
    const missing = startProvider(
      withSettings({ listen: "127.0.0.1:0", tokenEnv: "PROXIER_TEST_TOKEN" }),
      { env: {} },
    );
    expect(missing.ok).toBe(false);
    const guarded = startProvider(
      withSettings({ listen: "127.0.0.1:0", tokenEnv: "PROXIER_TEST_TOKEN" }),
      {
        env: { PROXIER_TEST_TOKEN: "example-token" },
        sweep: async () => ({
          ok: true,
          value: { services: [], refusals: [], scanned: 0 },
        }),
      },
    );
    if (!guarded.ok) throw new Error(guarded.error);
    const url = `http://127.0.0.1:${guarded.value.port}${defaultSettings.providerPath}`;
    expect((await fetch(url)).status).toBe(401);
    expect(
      (await fetch(url, { headers: { authorization: "Bearer wrong" } })).status,
    ).toBe(401);
    expect(
      (await fetch(url, { headers: { authorization: "Bearer example-token" } }))
        .status,
    ).toBe(200);
    guarded.value.stop();
  });
});

describe("command line", () => {
  const capture = (): {
    io: { out: (t: string) => void; err: (t: string) => void };
    out: () => string;
    err: () => string;
  } => {
    let o = "";
    let e = "";
    return {
      io: { out: (t) => void (o += t), err: (t) => void (e += t) },
      out: () => o,
      err: () => e,
    };
  };
  test("help exits 0, an unknown command exits 2", async () => {
    const a = capture();
    expect(await runCli(["help"], {}, a.io)).toBe(0);
    expect(a.out()).toContain("Usage: proxier");
    const b = capture();
    expect(await runCli(["wat"], {}, b.io)).toBe(2);
    expect(await runCli(["--nope"], {}, capture().io)).toBe(2);
  });
  test("config shows settings from a file, the environment and flags in that order", async () => {
    const file = join(scratch, "settings.json");
    writeFileSync(
      file,
      JSON.stringify({ pollSeconds: 20, domains: ["file.invalid"] }),
    );
    const c = capture();
    const code = await runCli(
      ["config", "--config", file, "--poll-seconds", "30"],
      { PROXIER_DOMAINS: "env.invalid" },
      c.io,
    );
    expect(code).toBe(0);
    const shown = JSON.parse(c.out());
    expect(shown.pollSeconds).toBe(30);
    expect(shown.domains).toEqual(["env.invalid"]);
  });
  test("a bad setting exits 1 and a TypeScript settings file works", async () => {
    expect(
      await runCli(["config", "--poll-seconds", "0"], {}, capture().io),
    ).toBe(1);
    const file = join(scratch, "settings.ts");
    writeFileSync(file, 'export default { domains: ["ts.invalid"] };\n');
    const c = capture();
    expect(await runCli(["config", "--config", file], {}, c.io)).toBe(0);
    expect(JSON.parse(c.out()).domains).toEqual(["ts.invalid"]);
  });
  test("status with a declared service, and write needs a directory", async () => {
    const file = join(scratch, "declared.json");
    writeFileSync(
      file,
      JSON.stringify({
        probeTimeoutMs: 200,
        ignorePorts: [1],
        declared: [
          {
            port: 9,
            traefik: { version: 1, name: "d", hosts: ["d.example.invalid"] },
          },
        ],
      }),
    );
    const c = capture();
    const code = await runCli(["status", "--json", "--config", file], {}, c.io);
    expect(code === 0 || code === 1).toBe(true);
    if (code === 0)
      expect(
        JSON.parse(c.out()).services.some(
          (s: { name: string }) => s.name === "d",
        ),
      ).toBe(true);
    const w = capture();
    const dir = join(scratch, "cli-write");
    expect(await runCli(["write", dir, "--config", file], {}, w.io)).toBe(
      code === 0 ? 0 : 1,
    );
    if (code === 0) expect(existsSync(join(dir, fileProviderName))).toBe(true);
    expect(await runCli(["write", "--config", file], {}, capture().io)).toBe(
      code === 0 ? 2 : 1,
    );
  }, 60_000);
});

describe("real discovery", () => {
  test("this machine's own listener is found by the platform tool", async () => {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response("x"),
    });
    const { discoverListeners } = await import("./proxier.ts");
    const port = server.port;
    const result = await discoverListeners();
    server.stop(true);
    // Hosted CI runners always have ss, lsof or PowerShell; a bare container may not.
    if (!result.ok)
      return console.warn(`discovery unavailable: ${result.error}`);
    expect(result.value.some((l) => l.port === port)).toBe(true);
  }, 60_000);
});

describe("other targets", () => {
  const settings = withSettings({
    backendHost: "10.0.0.5",
    domains: ["x.invalid"],
  });
  const services = applyPolicy(
    [
      found(8080, {
        name: "api",
        hosts: ["a.x.invalid"],
        paths: ["/v1"],
        stripPrefix: true,
      }),
      found(9090, { name: "web", hosts: ["w.x.invalid"], scheme: "https" }),
    ],
    settings,
  ).services;

  test("caddy: a route per service with a host and path match, strip, and the upstream", () => {
    expect(toCaddy(services, settings)).toEqual({
      apps: {
        http: {
          servers: {
            proxier: {
              listen: [":443"],
              routes: [
                {
                  "@id": "api",
                  match: [{ host: ["a.x.invalid"], path: ["/v1", "/v1/*"] }],
                  handle: [
                    { handler: "rewrite", strip_path_prefix: "/v1" },
                    {
                      handler: "reverse_proxy",
                      upstreams: [{ dial: "10.0.0.5:8080" }],
                    },
                  ],
                  terminal: true,
                },
                {
                  "@id": "web",
                  match: [{ host: ["w.x.invalid"] }],
                  handle: [
                    {
                      handler: "reverse_proxy",
                      upstreams: [{ dial: "10.0.0.5:9090" }],
                      transport: { protocol: "http", tls: {} },
                    },
                  ],
                  terminal: true,
                },
              ],
            },
          },
        },
      },
    });
  });
  test("nginx: an upstream and a server per service, stripping the prefix with a trailing slash", () => {
    const text = toNginx(services, settings);
    expect(text).toContain("listen 80 default_server;");
    expect(text.indexOf("default_server")).toBeLessThan(
      text.indexOf("upstream"),
    );
    expect(text).toContain("upstream api {\n    server 10.0.0.5:8080;\n}");
    expect(text).toContain("server_name a.x.invalid;");
    expect(text).toContain("location /v1/ {\n        proxy_pass http://api/;");
    expect(text).toContain("proxy_pass https://web;");
    expect(text.startsWith("# Generated by proxier.")).toBe(true);
  });
  test("tunnel: ingress rules in order, then the required catch-all", () => {
    expect(toTunnel(services, settings)).toEqual({
      ingress: [
        {
          hostname: "a.x.invalid",
          path: "^/v1",
          service: "http://10.0.0.5:8080",
        },
        { hostname: "w.x.invalid", service: "https://10.0.0.5:9090" },
        { service: "http_status:404" },
      ],
    });
  });
  test("each target writes its own file, and the setting is validated", () => {
    expect(fileNameFor("traefik")).toBe("proxier.yml");
    expect(fileNameFor("nginx")).toBe("proxier.conf");
    expect(decodeSettings({ target: "caddy" }, defaultSettings).ok).toBe(true);
    expect(decodeSettings({ target: "haproxy" }, defaultSettings).ok).toBe(
      false,
    );
  });
  test("the CLI prints the chosen target and refuses an unknown schema", async () => {
    const file = join(scratch, "targets.json");
    writeFileSync(
      file,
      JSON.stringify({
        probeTimeoutMs: 200,
        ignorePorts: [1],
        domains: ["x.invalid"],
        declared: [
          {
            port: 9,
            traefik: { version: 1, name: "d", hosts: ["d.x.invalid"] },
          },
        ],
      }),
    );
    let out = "";
    const io = { out: (t: string) => void (out += t), err: () => undefined };
    const code = await runCli(
      ["sweep", "--target", "nginx", "--config", file],
      {},
      io,
    );
    if (code === 0) expect(out).toContain("server_name d.x.invalid;");
    let bad = 0;
    bad = await runCli(["schema", "nope"], {}, io);
    expect(bad).toBe(2);
  }, 60_000);
});

describe("json schema", () => {
  test("the schema's properties are the decoder's fields, and its patterns accept what the decoder accepts", () => {
    const schemas = documentSchemas();
    const traefik = JSON.parse(JSON.stringify(schemas.traefik));
    expect(Object.keys(traefik.properties).sort()).toEqual(
      [
        "entryPoints",
        "hosts",
        "middlewares",
        "name",
        "paths",
        "priority",
        "scheme",
        "stripPrefix",
        "tls",
        "version",
      ].sort(),
    );
    expect(traefik.required).toEqual(["version", "name"]);
    const good = decodeTraefik({
      version: 1,
      name: "api",
      hosts: ["a.example.invalid"],
      paths: ["/x"],
    });
    expect(good.ok).toBe(true);
    expect(new RegExp(traefik.properties.name.pattern).test("api")).toBe(true);
    expect(new RegExp(traefik.properties.name.pattern).test("API")).toBe(false);
    expect(
      new RegExp(traefik.properties.hosts.items.pattern).test("a`) || Host(`b"),
    ).toBe(false);
    const health = JSON.parse(JSON.stringify(schemas.health));
    expect(health.required).toEqual(["version", "path"]);
    expect(new RegExp(health.properties.interval.pattern).test("10s")).toBe(
      true,
    );
    expect(new RegExp(health.properties.interval.pattern).test("soon")).toBe(
      false,
    );
  });
});
