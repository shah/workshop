/**
 * worktrees: git worktrees for parallel work, next to the repository.
 *
 * Every branch gets a folder beside the checkout (`<repo>.wt/<branch>`), so
 * several agents or people never share a working tree. It lists them with
 * what is worth knowing (uncommitted changes, remote branch deleted, merged),
 * creates one for a branch idempotently, and finds the ones that are safe to
 * remove: clean, under `<repo>.wt/`, and whose work is on the remote.
 *
 * One file, no dependencies beyond `node:` and Bun, no knowledge of workshop.
 * It shells out to `git`; nothing is written outside the repository and its
 * `.wt` folder, and nothing is removed unless the caller asks `remove`.
 */
import { basename, dirname, join, resolve, sep } from "node:path";

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type WorktreeProblem =
  | { readonly kind: "not-a-repository" }
  | { readonly kind: "bad-branch"; readonly branch: string }
  | {
      readonly kind: "add-failed";
      readonly branch: string;
      readonly path: string;
    };

export interface Worktree {
  readonly path: string;
  readonly branch?: string;
  readonly head: string;
  readonly main: boolean;
  readonly dirty: boolean;
  /** "gone" when the remote branch was deleted (merged PRs); "merged" when it is an ancestor of the default branch. */
  readonly stale?: "gone" | "merged";
}

const insensitive =
  process.platform === "win32" || process.platform === "darwin";

/** Git prints forward slashes on Windows and Windows is case-insensitive: compare resolved, folded paths. */
function inside(path: string, folder: string): boolean {
  const fold = (text: string): string =>
    insensitive ? resolve(text).toLowerCase() : resolve(text);
  return fold(path).startsWith(fold(folder) + sep);
}

/** Run git in `cwd`; the trimmed output, or undefined when git fails. */
export function git(cwd: string, ...args: string[]): string | undefined {
  try {
    const result = Bun.spawnSync(["git", "-C", cwd, ...args], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    });
    return result.exitCode === 0 ? result.stdout.toString().trim() : undefined;
  } catch {
    return undefined;
  }
}

const succeeded = (cwd: string, ...args: string[]): boolean => {
  try {
    return (
      Bun.spawnSync(["git", "-C", cwd, ...args], {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
      }).exitCode === 0
    );
  } catch {
    return false;
  }
};

/** The repository root that owns `cwd` (even from inside one of its worktrees) and where its worktrees live. */
export function locate(
  cwd: string,
): Result<{ root: string; base: string }, WorktreeProblem> {
  const common = git(
    cwd,
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  );
  if (common === undefined || common === "")
    return { ok: false, error: { kind: "not-a-repository" } };
  const root = basename(common) === ".git" ? dirname(common) : common;
  return { ok: true, value: { root, base: `${root}.wt` } };
}

/** `origin`'s default branch, else main or master, else HEAD. */
export function defaultRef(root: string): string {
  const origin = git(
    root,
    "symbolic-ref",
    "--quiet",
    "--short",
    "refs/remotes/origin/HEAD",
  );
  if (origin) return origin;
  for (const name of ["main", "master"])
    if (git(root, "rev-parse", "--verify", "--quiet", name)) return name;
  return "HEAD";
}

export function listWorktrees(root: string): Worktree[] {
  const text = git(root, "worktree", "list", "--porcelain") ?? "";
  const gone = new Set(
    (
      git(
        root,
        "for-each-ref",
        "--format=%(refname:short) %(upstream:track)",
        "refs/heads",
      ) ?? ""
    )
      .split("\n")
      .filter((line) => line.endsWith("[gone]"))
      .map((line) => line.split(" ")[0] ?? ""),
  );
  const base = defaultRef(root);
  const baseTip = git(root, "rev-parse", base);
  const found: Worktree[] = [];
  for (const block of text.split("\n\n").filter(Boolean)) {
    const field = (key: string): string | undefined =>
      block
        .split("\n")
        .find((line) => line.startsWith(`${key} `))
        ?.slice(key.length + 1);
    const reported = field("worktree");
    const path = reported ? resolve(reported) : reported;
    if (!path || block.includes("\nbare")) continue;
    const branch = field("branch")?.replace(/^refs\/heads\//, "");
    const head = field("HEAD") ?? "";
    const main = found.length === 0;
    const stale: "gone" | "merged" | undefined =
      branch && !main
        ? gone.has(branch)
          ? "gone"
          : head !== baseTip &&
              succeeded(root, "merge-base", "--is-ancestor", head, base)
            ? "merged"
            : undefined
        : undefined;
    found.push({
      path,
      ...(branch ? { branch } : {}),
      head: head.slice(0, 12),
      main,
      dirty: !!git(path, "status", "--porcelain"),
      ...(stale === undefined ? {} : { stale }),
    });
  }
  return found;
}

/** The worktree for a branch, created from `from` (or the default branch) when it does not exist. */
export function ensureWorktree(
  cwd: string,
  branch: string,
  from?: string,
): Result<{ path: string; created: boolean }, WorktreeProblem> {
  const home = locate(cwd);
  if (!home.ok) return home;
  const { root, base } = home.value;
  if (!succeeded(cwd, "check-ref-format", "--branch", branch))
    return { ok: false, error: { kind: "bad-branch", branch } };
  const existing = listWorktrees(root).find((w) => w.branch === branch);
  const path = existing?.path ?? join(base, branch.replaceAll("/", "-"));
  if (!existing) {
    const known = !!git(
      root,
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/heads/${branch}`,
    );
    const args = known
      ? ["worktree", "add", "--quiet", path, branch]
      : [
          "worktree",
          "add",
          "--quiet",
          "-b",
          branch,
          path,
          from ?? defaultRef(root),
        ];
    if (!succeeded(root, ...args))
      return { ok: false, error: { kind: "add-failed", branch, path } };
  }
  return { ok: true, value: { path, created: !existing } };
}

/**
 * The worktrees that are safe to remove: not the main one, no uncommitted
 * changes, inside `<repo>.wt/`, and whose remote branch is gone (or, with
 * `merged`, that are merged into the default branch).
 */
export function pruneCandidates(
  root: string,
  base: string,
  options: { readonly merged: boolean },
): Worktree[] {
  return listWorktrees(root).filter(
    (w) =>
      !w.main &&
      !w.dirty &&
      inside(w.path, base) &&
      (w.stale === "gone" || (options.merged && w.stale === "merged")),
  );
}

/** Remove one worktree and its local branch. False when git refuses (the worktree is left in place). */
export function removeWorktree(root: string, tree: Worktree): boolean {
  if (!succeeded(root, "worktree", "remove", tree.path)) return false;
  if (tree.branch !== undefined)
    succeeded(root, "branch", tree.stale === "gone" ? "-D" : "-d", tree.branch);
  return true;
}

/** Forget worktrees whose folders are already gone. */
export function pruneRecords(root: string): void {
  succeeded(root, "worktree", "prune");
}
