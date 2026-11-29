import { existsSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Folders that never hold a registered checkout, however deep the layout goes. */
const skipped = new Set(["node_modules", ".git"]);
/** <host>/<owner>/<repo>, and a few more levels for GitLab subgroups. */
const maxDepth = 6;
const minDepth = 2;

/**
 * Finds Git checkouts under a workspaces root: every folder at least two levels down
 * (<host>/<name>) that has a `.git` folder or file. A found checkout is not searched
 * further, so nested repositories and submodules are not offered. Sorted, so the
 * questions come in a steady order.
 */
export function findCheckouts(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number): void => {
    let names: string[];
    try {
      names = readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !skipped.has(entry.name))
        .filter((entry) => !entry.name.startsWith("."))
        .map((entry) => entry.name)
        .sort();
    } catch {
      return;
    }
    for (const name of names) {
      const path = join(dir, name);
      if (depth + 1 >= minDepth && existsSync(join(path, ".git")))
        found.push(path);
      else if (depth + 1 < maxDepth) walk(path, depth + 1);
    }
  };
  walk(root, 0);
  return found;
}

/** `github.com/owner/repo` for a path under the root, with forward slashes on every OS. */
export function underRoot(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

/** A registry name for a checkout: its folder name, then owner-folder, then every segment joined. */
export function nameCandidates(segments: readonly string[]): string[] {
  const last = segments.at(-1);
  if (!last) return [];
  const out = [last];
  const owner = segments.at(-2);
  if (owner) out.push(`${owner}-${last}`);
  if (segments.length > 2) out.push(segments.join("-"));
  return out;
}
