import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findCheckouts, nameCandidates, underRoot } from "./adopt.ts";

test("finds checkouts at <host>/<owner>/<repo> and in subgroups, not nested ones", () => {
  const root = mkdtempSync(join(tmpdir(), "adopt-"));
  const make = (...parts: string[]) =>
    mkdirSync(join(root, ...parts, ".git"), { recursive: true });
  make("github.com", "shah", "workshop");
  make("github.com", "shah", "workshop", "vendor", "inner");
  make("gitlab.com", "team", "sub", "app");
  make("local", "scratch");
  mkdirSync(join(root, "github.com", "shah", "empty"), { recursive: true });
  mkdirSync(join(root, "github.com", "shah", "node_modules", "x", ".git"), {
    recursive: true,
  });
  // A worktree has a .git file, not a folder.
  mkdirSync(join(root, "github.com", "shah", "wt"), { recursive: true });
  writeFileSync(join(root, "github.com", "shah", "wt", ".git"), "gitdir: x\n");
  make(".hidden", "a", "b");
  // A checkout straight under the root is not in the layout.
  mkdirSync(join(root, "stray", ".git"), { recursive: true });
  expect(findCheckouts(root).map((p) => underRoot(root, p))).toEqual([
    "github.com/shah/workshop",
    "github.com/shah/wt",
    "gitlab.com/team/sub/app",
    "local/scratch",
  ]);
});

test("a missing root finds nothing", () => {
  expect(findCheckouts("/nonexistent/adopt")).toEqual([]);
});

test("name candidates widen from the folder name", () => {
  expect(nameCandidates(["shah", "workshop"])).toEqual([
    "workshop",
    "shah-workshop",
  ]);
  expect(nameCandidates(["team", "sub", "app"])).toEqual([
    "app",
    "sub-app",
    "team-sub-app",
  ]);
  expect(nameCandidates([])).toEqual([]);
});
