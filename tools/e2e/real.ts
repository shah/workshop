/**
 * End-to-end checks against the real programs proxier feeds: Traefik (HTTP
 * and file providers), Caddy and nginx. They run in their own CI workflow
 * (`.github/workflows/real.yml`), outside the gate every push must pass, so
 * the daily loop never waits for a download.
 *
 *   bun tools/e2e/real.ts traefik|traefik-file|caddy|nginx
 *
 * The program under test must be on PATH. A tiny demo service announces itself
 * with proxier's own `serviceDocs`; proxier turns that into configuration; the
 * real program is started with it; a request for the demo's host must come
 * back from the demo, and a host outside the policy must not.
 */
import { spawn, type Subprocess } from "bun";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceDocs } from "../../src/ext/proxier.ts";

const mode = process.argv[2] ?? "";
const modes = ["traefik", "traefik-file", "caddy", "nginx"] as const;
type Mode = (typeof modes)[number];
const chosen = modes.find((m): m is Mode => m === mode);
if (chosen === undefined) {
  console.error(`usage: real.ts ${modes.join("|")}`);
  process.exit(2);
}

const root = mkdtempSync(join(tmpdir(), `proxier-${chosen}-`));
const children: Array<Subprocess> = [];
const ports = { demo: 18_301, provider: 18_302, front: 18_303 };
const domain = "example.test";
const goodHost = `demo.${domain}`;
const badHost = "demo.elsewhere.test";

const pause = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

function run(
  command: string[],
  env: Record<string, string> = {},
): Subprocess<"ignore", "inherit", "inherit"> {
  const child = spawn(command, {
    env: { ...process.env, ...env },
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  children.push(child);
  return child;
}

/** What the front end last answered, for the failure report. */
let lastSeen = "nothing yet";

/** A GET with a chosen Host header (fetch does not let a script set one). */
function asked(host: string, port: number): Promise<string | undefined> {
  return new Promise((done) => {
    const request = httpRequest(
      { host: "127.0.0.1", port, path: "/", headers: { host }, timeout: 2000 },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const body = Buffer.concat(chunks).toString();
          lastSeen = `${response.statusCode ?? "?"} ${body.slice(0, 200)}`;
          done(response.statusCode === 200 ? body : undefined);
        });
      },
    );
    request.on("error", (error) => {
      lastSeen = error.message;
      done(undefined);
    });
    request.on("timeout", () => {
      request.destroy();
      done(undefined);
    });
    request.end();
  });
}

async function until<T>(
  what: string,
  attempt: () => Promise<T | undefined>,
  seconds = 45,
): Promise<T> {
  for (let i = 0; i < seconds; i++) {
    const found = await attempt();
    if (found !== undefined) return found;
    await pause(1000);
  }
  throw new Error(`timed out waiting for ${what} (last answer: ${lastSeen})`);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The servers of a Caddy JSON configuration, found without casting. */
function serversOf(config: unknown): Array<Record<string, unknown>> {
  if (!isRecord(config)) return [];
  const apps = config["apps"];
  const http = isRecord(apps) ? apps["http"] : undefined;
  const servers = isRecord(http) ? http["servers"] : undefined;
  return isRecord(servers) ? Object.values(servers).filter(isRecord) : [];
}

const failures: string[] = [];
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
  if (!ok) failures.push(name);
}

// The demo service: announces itself and answers.
const docs = serviceDocs({
  name: "demo",
  traefik: { name: "demo", hosts: [goodHost] },
  health: { path: "/healthz", expect: 200 },
});
const demo = Bun.serve({
  hostname: "127.0.0.1",
  port: ports.demo,
  fetch: (request) =>
    docs(request) ??
    (new URL(request.url).pathname === "/healthz"
      ? new Response("ok")
      : new Response("hello from demo\n")),
});

const proxierEnv = {
  PROXIER_DOMAINS: domain,
  PROXIER_LISTEN: `127.0.0.1:${ports.provider}`,
  PROXIER_POLL_SECONDS: "1",
};
const proxier = [
  "bun",
  "--no-env-file",
  join(import.meta.dir, "../../src/ext/proxier.ts"),
];

/** Asynchronous on purpose: the demo service lives in this process and must answer proxier's probes. */
async function generated(target: string, name: string): Promise<string> {
  const out = join(root, `out-${target}`);
  const child = Bun.spawn([...proxier, "write", out], {
    env: { ...process.env, ...proxierEnv, PROXIER_TARGET: target },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [said, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`write ${target} failed: ${errors}`);
  const file = join(out, name);
  console.log(
    `--- proxier write (${target}) said:\n${said}${errors}\n--- ${name}:\n${existsSync(file) ? readFileSync(file, "utf8") : "(not written)"}\n---`,
  );
  return file;
}

try {
  switch (chosen) {
    case "traefik": {
      run([...proxier, "serve"], proxierEnv);
      writeFileSync(
        join(root, "traefik.yml"),
        [
          "entryPoints:",
          "  web:",
          `    address: 127.0.0.1:${ports.front}`,
          "providers:",
          "  http:",
          `    endpoint: http://127.0.0.1:${ports.provider}/traefik/dynamic`,
          "    pollInterval: 1s",
          "log:",
          "  level: INFO",
        ].join("\n"),
      );
      run(["traefik", `--configFile=${join(root, "traefik.yml")}`]);
      break;
    }
    case "traefik-file": {
      const file = await generated("traefik", "proxier.yml");
      const dir = join(root, "dynamic");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "proxier.yml"), readFileSync(file));
      writeFileSync(
        join(root, "traefik.yml"),
        [
          "entryPoints:",
          "  web:",
          `    address: 127.0.0.1:${ports.front}`,
          "providers:",
          "  file:",
          `    directory: ${dir}`,
          "log:",
          "  level: INFO",
        ].join("\n"),
      );
      run(["traefik", `--configFile=${join(root, "traefik.yml")}`]);
      break;
    }
    case "caddy": {
      const file = await generated("caddy", "proxier.caddy.json");
      const config: unknown = JSON.parse(readFileSync(file, "utf8"));
      // The emitted server listens on :443 for real use; here a plain port.
      for (const server of serversOf(config)) {
        server["listen"] = [`127.0.0.1:${ports.front}`];
        server["automatic_https"] = { disable: true };
      }
      const path = join(root, "caddy.json");
      writeFileSync(path, JSON.stringify(config));
      const validated = Bun.spawnSync(["caddy", "validate", "--config", path]);
      check(
        "caddy accepts the generated configuration",
        validated.exitCode === 0,
        validated.stderr.toString(),
      );
      run(["caddy", "run", "--config", path]);
      break;
    }
    case "nginx": {
      const fragment = readFileSync(
        await generated("nginx", "proxier.conf"),
        "utf8",
      ).replace(
        /listen 80( default_server)?;/g,
        (_all, def) => `listen 127.0.0.1:${ports.front}${def ?? ""};`,
      );
      const include = join(root, "proxier.conf");
      writeFileSync(include, fragment);
      const main = join(root, "nginx.conf");
      writeFileSync(
        main,
        [
          "error_log stderr info;",
          `pid ${join(root, "nginx.pid")};`,
          "events {}",
          "http {",
          `  access_log ${join(root, "access.log")};`,
          `  client_body_temp_path ${join(root, "body")};`,
          `  proxy_temp_path ${join(root, "proxy")};`,
          `  fastcgi_temp_path ${join(root, "fastcgi")};`,
          `  uwsgi_temp_path ${join(root, "uwsgi")};`,
          `  scgi_temp_path ${join(root, "scgi")};`,
          `  include ${include};`,
          "}",
        ].join("\n"),
      );
      const tested = Bun.spawnSync(["nginx", "-t", "-c", main, "-p", root]);
      check(
        "nginx accepts the generated configuration",
        tested.exitCode === 0,
        tested.stderr.toString(),
      );
      run(["nginx", "-c", main, "-p", root, "-g", "daemon off;"]);
      break;
    }
  }

  const answer = await until(`${chosen} to route ${goodHost}`, () =>
    asked(goodHost, ports.front),
  );
  check(
    `${chosen} routes ${goodHost} to the demo service`,
    answer.includes("hello from demo"),
    answer,
  );
  const refused = await asked(badHost, ports.front);
  check(
    `${chosen} does not route a host the policy never approved`,
    refused === undefined || !refused.includes("hello from demo"),
    String(refused),
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  for (const child of children)
    console.error(`child ${child.pid}: exited=${child.exitCode ?? "no"}`);
  failures.push("run");
} finally {
  for (const child of children) child.kill();
  demo.stop(true);
}
if (failures.length > 0) {
  console.error(`\n${failures.length} failure(s): ${failures.join(", ")}`);
  process.exit(1);
}
console.log("\nAll real-program checks passed.");
process.exit(0);
