import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  atcConfig,
  commandNameOf,
  otlpSpan,
  recordUsage,
  shellKind,
  usageFiles,
  usageSummary,
  type UsageEvent,
} from "./telemetry";

const known = ["git", "git add", "git clone", "doctor", "ssh discover"];
const event = (over: Partial<UsageEvent> = {}): UsageEvent => ({
  startedAt: new Date().toISOString(),
  command: "doctor",
  exitCode: 0,
  durationMs: 12.4,
  version: "0.0.0",
  os: "linux",
  arch: "x64",
  shell: "bash",
  agent: false,
  ...over,
});

test("the command name never contains an argument", () => {
  expect(
    commandNameOf(["git", "add", "https://secret/repo", "--name", "x"], known),
  ).toBe("git add");
  expect(commandNameOf(["--json", "doctor"], known)).toBe("doctor");
  expect(commandNameOf(["git", "frobnicate", "mysecret"], known)).toBe("git");
  expect(commandNameOf(["mysecret"], known)).toBe("unknown");
});

test("shell kind", () => {
  expect(shellKind({ SHELL: "/usr/bin/zsh" })).toBe("zsh");
  expect(shellKind({ PSModulePath: "x" })).toBe("pwsh");
  expect(shellKind({})).toBe("");
});

test("records to SQLite and OTLP, and summarises", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ws-telemetry-"));
  const files = usageFiles(dir);
  await recordUsage(files, event());
  await recordUsage(files, event({ exitCode: 1, durationMs: 30 }));
  await recordUsage(files, event({ command: "git add" }));
  const rows = await usageSummary(files.db);
  expect(rows[0]).toMatchObject({ command: "doctor", runs: 2, failures: 1 });
  const lines = readFileSync(files.otlp, "utf8").trim().split("\n");
  expect(lines).toHaveLength(3);
  const span = JSON.parse(lines[0] ?? "");
  expect(span.resourceSpans[0].scopeSpans[0].spans[0].name).toBe(
    "workshop.command",
  );
});

test("a record holds no free text beyond the fixed fields", async () => {
  const span = JSON.stringify(otlpSpan(event(), "m"));
  expect(span).not.toMatch(/\/home|C:\\\\|@/);
});

test("osquery config names the table and the file", () => {
  const cfg = atcConfig("/s/usage.db");
  expect(cfg.auto_table_construction.workshop_usage.path).toBe("/s/usage.db");
  expect(cfg.auto_table_construction.workshop_usage.columns).toContain(
    "exit_code",
  );
});

test("recording to an unwritable place does not throw", async () => {
  await recordUsage(
    { db: "/proc/nope/usage.db", otlp: "/proc/nope/o", off: "" },
    event(),
  );
});
