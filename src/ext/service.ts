/**
 * `workshop service`: the proxier commands. Services that serve `/.service/`
 * documents are found on this machine and handed to Traefik, either as an HTTP
 * provider (`serve`) or as a file-provider file (`write`). All the work is in
 * `proxier.ts`, a standalone file that needs nothing from workshop. Contributed
 * by profile.d/service.ts; loaded only when it runs.
 */
import { runCli } from "./proxier.ts";
import type { CommanderCommand, ExtApi } from "../workshop.ts";

const leaves = [
  ["status", "List the services found here and what was refused, and why"],
  ["sweep", "Print Traefik's dynamic configuration for the services found"],
  [
    "health",
    "Check each service found with its health document (exits 1 if one fails)",
  ],
  [
    "serve",
    "Serve a Traefik HTTP provider (loopback unless a bearer token is set)",
  ],
  ["write", "Write a Traefik file-provider file into a directory"],
  [
    "schema",
    "Print the JSON Schema of a /.service document (traefik, health or index)",
  ],
  ["config", "Print the proxier settings in effect"],
] as const;

export function register(group: CommanderCommand, api: ExtApi): void {
  for (const [name, summary] of leaves)
    group
      .command(name)
      .description(
        `${summary}. Takes proxier's options: workshop service ${name} --help`,
      )
      .helpOption(false)
      .allowUnknownOption()
      .allowExcessArguments()
      .option("--json", "print JSON (sweep and config always do)")
      .argument("[args...]")
      .action(async (args: string[], o: { json?: boolean }) => {
        const code = await runCli(
          [name, ...(o.json ? ["--json"] : []), ...args],
          api.ctx.env,
          {
            out: (text) => void process.stdout.write(text),
            err: (text) => void process.stderr.write(text),
          },
        );
        if (code === 2)
          throw new api.UsageError("see `workshop service --help`");
        if (code !== 0) process.exitCode = code;
      });
}
