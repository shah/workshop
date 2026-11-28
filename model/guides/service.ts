/** Guide for the service profile. */
import { code, ol, p, ul } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "service",
  title: "service: services describe themselves, Traefik follows",
  sections: {
    whatItIs: [
      p(
        `The \`workshop service\` command group, and \`src/ext/proxier.ts\`, the single dependency-free file behind it. A service that serves a few small documents under \`/.service/\` is picked up with no registration: \`traefik.ts.json\` says which hosts and paths it wants, \`health.ts.json\` says how to check it, and an optional \`index.json\` lists what it offers. proxier finds services by what is listening, asks each one with a single GET, decodes the answer, applies your policy, and gives Traefik the result as an HTTP provider or a file. It is not installed by default; this profile appears where Traefik already is.`,
      ),
      p(
        `The \`.ts\` form of each document is for people and for the service itself: it is typed TypeScript that can compute values from the environment, and \`serviceDocs()\` serves both the source and the JSON it produces. proxier reads only the JSON and never executes anything it fetches.`,
      ),
    ],
    whenItApplies: [
      p(
        `When \`traefik\` is on PATH, the \`traefik\` service is running, or a container named \`traefik\` (or running a \`traefik\` image) is up under Docker or Podman. Anywhere else \`workshop service\` is still listed, exits 2 and says how to get Traefik, and \`workshop profile catalog service\` shows it as not active here. \`proxier.ts\` itself needs none of this: copy it into any project and run \`bun proxier.ts\`.`,
      ),
    ],
    howItWorks: [
      ol(
        `**Discover.** Listening TCP sockets come from \`ss\` (Linux, with \`/proc/net/tcp\` as the fallback), \`lsof\` (macOS) or \`Get-NetTCPConnection\` (Windows). SSH, mail, DNS and database ports are skipped, and so is proxier's own port. Services you declare in settings are added.`,
        `**Ask.** One GET per candidate for \`<prefix>/index.json\` and the documents it names: one second each by default (\`probeTimeoutMs\`), no redirects followed, a 16 KB cap, JSON content type required. Anything else is "not a service".`,
        `**Decode.** Every field is checked by a typed decoder; host names, paths, middleware names and entry-point names are matched against strict patterns before they can reach a Traefik rule, so a document cannot inject rule syntax.`,
        `**Apply policy.** Hosts must be inside \`domains\`; a service with no host gets \`<name>.<first domain>\`. Middlewares must be in \`approvedMiddlewares\` and entry points in \`entryPoints\`. The backend address always comes from the socket you found (or \`backendHost\`); a document can never change it or turn off TLS verification. Two services with the same name or the same host and path are both left out, and \`status\` says why.`,
        `**Hand over.** \`serve\` answers Traefik's HTTP provider endpoint and keeps the last good configuration if a sweep fails. \`write <dir>\` writes \`proxier.yml\` for Traefik's file provider, replacing it only when it changed. The same services can feed other proxies: \`--target caddy\` (Caddy JSON, \`proxier.caddy.json\`), \`--target nginx\` (upstream and server blocks, \`proxier.conf\`) and \`--target tunnel\` (a Cloudflare Tunnel \`ingress\` list, \`proxier.cloudflared.yml\`).`,
      ),
      p(
        `\`serve\` listens on loopback unless \`tokenEnv\` names an environment variable holding a bearer token, and then checks it in constant time. proxier never writes a firewall rule and never touches Traefik's static configuration.`,
      ),
    ],
    install: [
      p(
        `Traefik is not in the default Debian or Ubuntu repositories. Take a release binary from [github.com/traefik/traefik/releases](https://github.com/traefik/traefik/releases), or run it as a container. \`brew install traefik\` on macOS and \`winget install Traefik.Traefik\` on Windows work too (\`workshop profile catalog service\` prints the command for this machine). workshop does not install it for you.`,
      ),
      p(`Point Traefik at proxier in its static configuration:`),
      code(
        "yaml",
        `providers:
  http:
    endpoint: "http://127.0.0.1:8199/traefik/dynamic"
    pollInterval: "10s"`,
      ),
    ],
    useIt: [
      ul(
        `\`workshop service status\`: what was found, what was refused, and why (add \`--json\`).`,
        `\`workshop service sweep\`: the Traefik dynamic configuration it would serve.`,
        `\`workshop service health\`: check every service with its health document; exits 1 if one fails.`,
        `\`workshop service serve\`: the HTTP provider. \`workshop service write /etc/traefik/dynamic\` is the file-provider alternative.`,
        `\`workshop service schema traefik\` (or \`health\`, \`index\`): the JSON Schema of a document, so a service written in any language can validate what it serves.`,
        `\`workshop service config\`: the settings in effect. Every setting is a flag (\`--domains example.invalid\`), an environment variable (\`PROXIER_DOMAINS\`), or a key in a JSON or TypeScript file given with \`--config\`.`,
      ),
      p(
        `A service publishes itself like this (\`example.invalid\` is a placeholder):`,
      ),
      code(
        "ts",
        `import { serviceDocs } from "./proxier.ts";

const docs = serviceDocs({
  traefik: () => ({ name: "api", hosts: [\`api.\${process.env.DOMAIN ?? "example.invalid"}\`] }),
  health: { path: "/healthz" },
  sources: { traefik: import.meta.path },
});
Bun.serve({ port: 3000, fetch: (request) => docs(request) ?? new Response("hello\\n") });`,
      ),
    ],
    turnItOff: [
      p(
        `Nothing runs on its own. Stop \`workshop service serve\`, or remove Traefik so the group goes inactive; services stay untouched because proxier only reads. A shipped profile can't be edited away (the next \`workshop apply\` restores it).`,
      ),
    ],
    troubleshooting: [
      ul(
        `**A service is not found.** Run \`workshop service status\`: a refusal names the reason. Check that \`curl http://127.0.0.1:<port>/.service/traefik.ts.json\` returns JSON with a JSON content type, that the port is not in \`ignorePorts\`, and that it is listening where proxier can reach it.`,
        `**"is outside domains".** The service asked for a host you did not approve. Add the domain to \`domains\`, or fix the service.`,
        `**"more than one service".** Two services claim the same name or route. Neither is served until one changes.`,
        `**\`serve\` refuses to start.** Listening beyond loopback needs \`tokenEnv\`, and that variable must be set.`,
        `**Containers.** A container's published port shows up as a listening socket on the host, so it is found like any other service. Use Traefik's own Docker provider for label-based discovery.`,
      ),
    ],
  },
};
