/**
 * Local usage telemetry for workshop, shaped like OpenTelemetry. Nothing here touches the
 * network. One record per command goes to a SQLite file (which osquery reads as a table)
 * and to an OTLP/JSON-lines file (which any collector's file reader can ship).
 *
 * Privacy rule, kept by the types: a record holds the command NAME (from a fixed list),
 * its exit code, how long it took, and facts about the machine kind. Never arguments,
 * paths, host names, repository names or user names.
 */
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type UsageEvent = {
  /** ISO 8601 time the command started. */
  startedAt: string;
  /** One of the fixed command names, or "unknown". */
  command: string;
  exitCode: number;
  durationMs: number;
  version: string;
  os: string;
  arch: string;
  /** "bash", "zsh", "fish", "pwsh", "cmd" or "" when not known. */
  shell: string;
  /** True when an AI agent was driving. */
  agent: boolean;
};

/** Where one machine's usage lives, under the state folder. */
export type UsageFiles = { db: string; otlp: string; off: string };

export function usageFiles(stateDir: string): UsageFiles {
  return {
    db: `${stateDir}/usage.db`,
    otlp: `${stateDir}/otlp.jsonl`,
    off: `${stateDir}/telemetry.off`,
  };
}

/** The longest known command whose words start argv (flags skipped), or "unknown". Never returns an argument. */
export function commandNameOf(
  argv: readonly string[],
  known: readonly string[],
): string {
  const words = argv.filter((a) => !a.startsWith("-"));
  let best = "unknown";
  let bestParts = 0;
  for (const name of known) {
    const parts = name.split(" ");
    if (parts.length > bestParts && parts.every((p, i) => words[i] === p)) {
      best = name;
      bestParts = parts.length;
    }
  }
  return best;
}

export function shellKind(env: Record<string, string | undefined>): string {
  const sh = env["SHELL"]?.split(/[\\/]/).pop() ?? "";
  if (["bash", "zsh", "fish"].includes(sh)) return sh;
  if (env["PSModulePath"] && !sh) return "pwsh";
  if (env["ComSpec"] && !sh) return "cmd";
  return "";
}

const schema = `
create table if not exists command_event (
  started_at text not null,
  command text not null,
  exit_code integer not null,
  duration_ms integer not null,
  version text not null,
  os text not null,
  arch text not null,
  shell text not null,
  agent integer not null,
  machine_id text not null
);
create index if not exists command_event_started on command_event (started_at);
create table if not exists meta (key text primary key, value text not null);
`;

/** Append one event. Never throws: telemetry must not break a command. */
export async function recordUsage(
  files: UsageFiles,
  event: UsageEvent,
  keepDays = 90,
): Promise<void> {
  try {
    mkdirSync(dirname(files.db), { recursive: true });
    const { Database } = await import("bun:sqlite");
    const db = new Database(files.db, { create: true });
    try {
      db.run("pragma journal_mode = wal");
      db.run("pragma busy_timeout = 250");
      db.run(schema);
      const row = db
        .query<{ value: string }, []>(
          "select value from meta where key = 'machine_id'",
        )
        .get();
      const machineId = row?.value ?? randomUUID();
      if (!row)
        db.run(
          "insert or ignore into meta (key, value) values ('machine_id', ?)",
          [machineId],
        );
      db.run(
        "insert into command_event (started_at, command, exit_code, duration_ms, version, os, arch, shell, agent, machine_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          event.startedAt,
          event.command,
          event.exitCode,
          Math.round(event.durationMs),
          event.version,
          event.os,
          event.arch,
          event.shell,
          event.agent ? 1 : 0,
          machineId,
        ],
      );
      const cutoff = new Date(Date.now() - keepDays * 86_400_000).toISOString();
      db.run("delete from command_event where started_at < ?", [cutoff]);
      appendFileSync(files.otlp, otlpLine(event, machineId) + "\n");
    } finally {
      db.close();
    }
  } catch {
    // Telemetry is best effort.
  }
}

type OtlpValue =
  { stringValue: string } | { intValue: string } | { boolValue: boolean };
type OtlpAttribute = { key: string; value: OtlpValue };
const str = (key: string, value: string): OtlpAttribute => ({
  key,
  value: { stringValue: value },
});
const int = (key: string, value: number): OtlpAttribute => ({
  key,
  value: { intValue: String(Math.round(value)) },
});
const bool = (key: string, value: boolean): OtlpAttribute => ({
  key,
  value: { boolValue: value },
});

const hex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

/** One OTLP/JSON `ExportTraceServiceRequest`: a single `workshop.command` span. */
export function otlpSpan(event: UsageEvent, machineId: string): object {
  const start = BigInt(Date.parse(event.startedAt)) * 1_000_000n;
  const end = start + BigInt(Math.round(event.durationMs * 1_000_000));
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            str("service.name", "workshop"),
            str("service.version", event.version),
            str("os.type", event.os),
            str("host.arch", event.arch),
            str("workshop.machine_id", machineId),
          ],
        },
        scopeSpans: [
          {
            scope: { name: "workshop" },
            spans: [
              {
                traceId: hex(16),
                spanId: hex(8),
                name: "workshop.command",
                kind: 1,
                startTimeUnixNano: start.toString(),
                endTimeUnixNano: end.toString(),
                attributes: [
                  str("workshop.command", event.command),
                  int("workshop.exit_code", event.exitCode),
                  str("workshop.shell", event.shell),
                  bool("workshop.agent", event.agent),
                ],
                status: { code: event.exitCode === 0 ? 1 : 2 },
              },
            ],
          },
        ],
      },
    ],
  };
}

export function otlpLine(event: UsageEvent, machineId: string): string {
  return JSON.stringify(otlpSpan(event, machineId));
}

/** An osquery config that shows `usage.db` as the table `workshop_usage` (Auto Table Construction). */
export type AtcConfig = {
  auto_table_construction: {
    workshop_usage: { query: string; path: string; columns: string[] };
  };
};

export function atcConfig(dbPath: string): AtcConfig {
  return {
    auto_table_construction: {
      workshop_usage: {
        query:
          "select started_at, command, exit_code, duration_ms, version, os, arch, shell, agent, machine_id from command_event",
        path: dbPath,
        columns: [
          "started_at",
          "command",
          "exit_code",
          "duration_ms",
          "version",
          "os",
          "arch",
          "shell",
          "agent",
          "machine_id",
        ],
      },
    },
  };
}

export type UsageRow = {
  command: string;
  runs: number;
  failures: number;
  avgMs: number;
};

/** Per-command totals for the last `days` days; empty when nothing was recorded. */
export async function usageSummary(db: string, days = 30): Promise<UsageRow[]> {
  try {
    const { Database } = await import("bun:sqlite");
    const handle = new Database(db, { readonly: true });
    try {
      const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
      const rows = handle
        .query<UsageRow, [string]>(
          "select command, count(*) as runs, sum(exit_code != 0) as failures, avg(duration_ms) as avgMs from command_event where started_at >= ? group by command order by runs desc",
        )
        .all(cutoff);
      return rows.map((r) => ({
        command: r.command,
        runs: Number(r.runs),
        failures: Number(r.failures),
        avgMs: Math.round(Number(r.avgMs)),
      }));
    } finally {
      handle.close();
    }
  } catch {
    return [];
  }
}
