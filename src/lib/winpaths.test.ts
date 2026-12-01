import { expect, test } from "bun:test";
import {
  caseCollisions,
  insideOneDrive,
  segmentProblem,
  windowsPathProblem,
} from "./winpaths";

test("segments Windows cannot hold", () => {
  for (const bad of [
    "",
    ".",
    "..",
    "con",
    "NUL.txt",
    "lpt3",
    "a.",
    "a ",
    "a:b",
    "a?b",
    "x|y",
  ])
    expect(segmentProblem(bad)).toBeDefined();
  for (const ok of ["repo", "my.repo", "console", "com10", "a-b_c"])
    expect(segmentProblem(ok)).toBeUndefined();
  expect(segmentProblem("a".repeat(256))).toBeDefined();
  expect(segmentProblem("e\u0301")).toBeDefined();
  expect(segmentProblem("\u00e9")).toBeUndefined();
});

test("full path length", () => {
  expect(windowsPathProblem(["a"], "C:\\" + "x".repeat(300))).toContain("259");
  expect(windowsPathProblem(["a"], "C:\\short")).toBeUndefined();
  expect(windowsPathProblem(["a", "aux"], "C:\\short")).toContain("aux");
});

test("case collisions", () => {
  expect(caseCollisions(["github.com/O/R", "github.com/o/r", "x/y"])).toEqual([
    "github.com/o/r",
  ]);
  expect(caseCollisions(["a", "a"])).toEqual([]);
});

test("OneDrive detection", () => {
  const env = { OneDrive: "C:\\Users\\u\\OneDrive" };
  expect(insideOneDrive("c:\\users\\u\\onedrive\\Documents\\w", env)).toBe(
    "C:\\Users\\u\\OneDrive",
  );
  expect(insideOneDrive("C:\\Users\\u\\workspaces", env)).toBeUndefined();
  expect(insideOneDrive("C:\\Users\\u\\OneDrive - Acme\\w", {})).toBe(
    "C:\\Users\\u\\OneDrive - Acme",
  );
  expect(insideOneDrive("C:\\Users\\u\\OneDrive2\\w", {})).toBeUndefined();
});
