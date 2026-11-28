import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  defaultRef,
  ensureWorktree,
  git,
  listWorktrees,
  locate,
  pruneCandidates,
  pruneRecords,
  removeWorktree,
} from "./worktrees.ts";

const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "worktrees-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The same folder, whatever the slashes and case a platform prints. */
const same = (a: string, b: string): boolean =>
  resolve(a).toLowerCase() === resolve(b).toLowerCase();

const sh = (cwd: string, ...args: string[]): string => {
  const out = git(
    cwd,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    ...args,
  );
  if (out === undefined)
    throw new Error(`git ${args.join(" ")} failed in ${cwd}`);
  return out;
};

/** A repository with one commit on main, and a bare origin it has pushed to. */
function fixture(name: string): { repo: string; origin: string } {
  const origin = join(scratch, `${name}-origin.git`);
  const repo = join(scratch, name);
  mkdirSync(repo, { recursive: true });
  Bun.spawnSync(["git", "init", "--bare", "--quiet", "-b", "main", origin]);
  Bun.spawnSync(["git", "init", "--quiet", "-b", "main", repo]);
  writeFileSync(join(repo, "a.txt"), "a\n");
  sh(repo, "add", "-A");
  sh(repo, "commit", "--quiet", "-m", "first");
  sh(repo, "remote", "add", "origin", origin);
  sh(repo, "push", "--quiet", "-u", "origin", "main");
  return { repo, origin };
}

describe("worktrees", () => {
  test("outside a repository, locate says so", () => {
    const empty = join(scratch, "not-a-repo");
    mkdirSync(empty);
    const found = locate(empty);
    expect(found.ok).toBe(false);
    expect(ensureWorktree(empty, "x").ok).toBe(false);
  });

  test("a branch gets a worktree beside the repo, and asking again changes nothing", () => {
    const { repo } = fixture("one");
    const first = ensureWorktree(repo, "feat/login");
    expect(first.ok && first.value.created).toBe(true);
    if (!first.ok) return;
    expect(same(first.value.path, join(`${repo}.wt`, "feat-login"))).toBe(true);
    const again = ensureWorktree(repo, "feat/login");
    expect(again.ok && again.value).toEqual({
      path: first.value.path,
      created: false,
    });
    // From inside the worktree it resolves to the same repository.
    const home = locate(first.value.path);
    expect(home.ok && same(home.value.root, repo)).toBe(true);
    const trees = listWorktrees(repo);
    expect(trees.map((t) => t.branch)).toEqual(["main", "feat/login"]);
    expect(trees[0]?.main).toBe(true);
    expect(trees[1]?.dirty).toBe(false);
  });

  test("a bad branch name is refused, an existing branch is checked out", () => {
    const { repo } = fixture("two");
    const bad = ensureWorktree(repo, "no spaces allowed");
    expect(!bad.ok && bad.error.kind).toBe("bad-branch");
    sh(repo, "branch", "existing");
    const made = ensureWorktree(repo, "existing");
    expect(made.ok && made.value.created).toBe(true);
    expect(defaultRef(repo)).toBe("main");
  });

  test("dirty worktrees are reported and never pruned", () => {
    const { repo } = fixture("three");
    const made = ensureWorktree(repo, "wip");
    if (!made.ok) throw new Error("no worktree");
    writeFileSync(join(made.value.path, "new.txt"), "x");
    const tree = listWorktrees(repo).find((t) => t.branch === "wip");
    expect(tree?.dirty).toBe(true);
    const home = locate(repo);
    if (!home.ok) throw new Error("no repo");
    expect(
      pruneCandidates(home.value.root, home.value.base, { merged: true }),
    ).toEqual([]);
  });

  test("a branch merged into main is stale 'merged', pruned only with merged, and then removed with its branch", () => {
    const { repo } = fixture("four");
    const made = ensureWorktree(repo, "done");
    if (!made.ok) throw new Error("no worktree");
    writeFileSync(join(made.value.path, "b.txt"), "b\n");
    sh(made.value.path, "add", "-A");
    sh(made.value.path, "commit", "--quiet", "-m", "work");
    sh(repo, "merge", "--quiet", "--ff-only", "done");
    // A branch level with the default branch is brand new, not merged: main moves on first.
    writeFileSync(join(repo, "later.txt"), "later\n");
    sh(repo, "add", "-A");
    sh(repo, "commit", "--quiet", "-m", "later");
    const tree = listWorktrees(repo).find((t) => t.branch === "done");
    expect(tree?.stale).toBe("merged");
    const home = locate(repo);
    if (!home.ok) throw new Error("no repo");
    expect(
      pruneCandidates(home.value.root, home.value.base, { merged: false }),
    ).toEqual([]);
    const victims = pruneCandidates(home.value.root, home.value.base, {
      merged: true,
    });
    expect(victims.map((t) => t.branch)).toEqual(["done"]);
    const victim = victims[0];
    if (victim === undefined) throw new Error("no victim");
    expect(removeWorktree(home.value.root, victim)).toBe(true);
    pruneRecords(home.value.root);
    expect(listWorktrees(repo).map((t) => t.branch)).toEqual(["main"]);
    expect(
      git(repo, "rev-parse", "--verify", "--quiet", "refs/heads/done"),
    ).toBeUndefined();
  });

  test("a branch whose remote is deleted is stale 'gone' and pruned by default", () => {
    const { repo } = fixture("five");
    const made = ensureWorktree(repo, "shipped");
    if (!made.ok) throw new Error("no worktree");
    writeFileSync(join(made.value.path, "c.txt"), "c\n");
    sh(made.value.path, "add", "-A");
    sh(made.value.path, "commit", "--quiet", "-m", "work");
    sh(made.value.path, "push", "--quiet", "-u", "origin", "shipped");
    sh(repo, "push", "--quiet", "origin", "--delete", "shipped");
    sh(repo, "fetch", "--quiet", "--prune");
    expect(listWorktrees(repo).find((t) => t.branch === "shipped")?.stale).toBe(
      "gone",
    );
    const home = locate(repo);
    if (!home.ok) throw new Error("no repo");
    expect(
      pruneCandidates(home.value.root, home.value.base, { merged: false }).map(
        (t) => t.branch,
      ),
    ).toEqual(["shipped"]);
  });
});
