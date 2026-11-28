// `workshop service`: find the services on this machine that describe
// themselves under /.service/ and hand them to Traefik (proxier). Not installed
// by default; it shows up where Traefik is (on PATH, running as a service, or
// running as a container) and is listed in `workshop profile catalog`
// everywhere else.
import type {
  CommandGroup,
  ProfileAbout,
  ProfileInstall,
  Selector,
} from "../workshop.ts";

export const selector = {
  kind: "any",
  of: [
    { kind: "has", command: "traefik" },
    { kind: "service", name: "traefik", state: "running" },
    { kind: "container", name: "traefik" },
  ],
} satisfies Selector;

export const commands = {
  group: "service",
  summary:
    "Find services that describe themselves under /.service/ and hand them to Traefik",
  effects: {
    status: "query",
    sweep: "query",
    health: "query",
    serve: "run",
    write: "change",
    config: "query",
    schema: "query",
  },
  activatesWhen:
    "traefik is on PATH, running as a service, or running as a container",
  advice:
    "Install Traefik (see `workshop profile catalog service`); workshop never installs it for you.",
  load: () => import("../ext/service.ts"),
} satisfies CommandGroup;

export const about = {
  title: "Service discovery for Traefik",
  summary:
    "Services that serve /.service/traefik.ts.json are found by listening port and handed to Traefik, as an HTTP provider or a file-provider file. Nothing fetched is ever executed, and the owner's policy (domains, middlewares, entry points) decides what is served.",
  use: "Run `workshop service status` to see what was found and what was refused, then `workshop service serve` for an HTTP provider (point Traefik's providers.http.endpoint at it) or `workshop service write <dir>` for a file provider. proxier.ts is also a standalone file you can copy into any project.",
} satisfies ProfileAbout;

export const install = {
  packages: { brew: ["traefik"], winget: ["Traefik.Traefik"] },
  note: "Traefik is not in the default Debian or Ubuntu repositories: download the release from github.com/traefik/traefik/releases or run it as a container.",
} satisfies ProfileInstall;
