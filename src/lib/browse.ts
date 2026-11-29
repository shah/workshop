/** One repository you can reach on a Git host, as the host's own CLI (gh or glab) reports it. */
export type RemoteRepo = {
  host: "github.com" | "gitlab.com";
  /** owner/repo, or group/subgroup/repo on GitLab. */
  path: string;
  /** The HTTPS clone URL. */
  url: string;
  archived: boolean;
  fork: boolean;
};

/**
 * `gh api --paginate` and `glab api --paginate` print one JSON value per page, back to back:
 * arrays, or objects when a `--jq` expression was used. Reads all of them, in order.
 */
export function parseJsonStream(text: string): unknown[] {
  const out: unknown[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0 && start >= 0) {
        out.push(JSON.parse(text.slice(start, i + 1)));
        start = -1;
      }
    }
  }
  return out.flatMap((value) => (Array.isArray(value) ? value : [value]));
}

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** From `gh api user/repos` or `orgs/X/repos` (the REST repo objects). */
export function fromGitHub(items: readonly unknown[]): RemoteRepo[] {
  const repos: RemoteRepo[] = [];
  for (const item of items) {
    if (!record(item)) continue;
    const path = item["full_name"];
    const url = item["clone_url"];
    if (typeof path !== "string" || typeof url !== "string") continue;
    repos.push({
      host: "github.com",
      path,
      url,
      archived: item["archived"] === true,
      fork: item["fork"] === true,
    });
  }
  return repos;
}

/** From `glab api projects` or `groups/X/projects` (the REST project objects). */
export function fromGitLab(items: readonly unknown[]): RemoteRepo[] {
  const repos: RemoteRepo[] = [];
  for (const item of items) {
    if (!record(item)) continue;
    const path = item["path_with_namespace"];
    const url = item["http_url_to_repo"];
    if (typeof path !== "string" || typeof url !== "string") continue;
    repos.push({
      host: "gitlab.com",
      path,
      url,
      archived: item["archived"] === true,
      fork: record(item["forked_from_project"]),
    });
  }
  return repos;
}

/** What to leave out of the pick-list. `known` holds `host/path` of what is already registered or on disk. */
export function offerable(
  repos: readonly RemoteRepo[],
  options: {
    archived: boolean;
    forks: boolean;
    known: ReadonlySet<string>;
  },
): RemoteRepo[] {
  const seen = new Set<string>();
  return repos
    .filter((r) => options.archived || !r.archived)
    .filter((r) => options.forks || !r.fork)
    .filter((r) => {
      const key = `${r.host}/${r.path}`.toLowerCase();
      if (options.known.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}
