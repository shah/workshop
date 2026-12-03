import { expect, test } from "bun:test";
import {
  belowLts,
  defaultsToWindowsPowerShell,
  isNewer,
  pwshLtsAdvice,
  pwshNotice,
  parseVersion,
} from "./pwshcheck.ts";

test("parseVersion", () => {
  expect(parseVersion("v7.5.4")).toEqual([7, 5, 4]);
  expect(parseVersion("x")).toBeUndefined();
});
test("isNewer", () => {
  expect(isNewer("v7.6.0", "7.5.4")).toBe(true);
  expect(isNewer("7.5.4", "7.5.4")).toBe(false);
  expect(isNewer("7.5.3", "7.5.4")).toBe(false);
  expect(isNewer("7.6.0-preview.1", "7.5.4")).toBe(false);
  expect(isNewer("7.10.0", "7.9.9")).toBe(true);
});
test("pwshNotice", () => {
  expect(pwshNotice("7.5.4", "v7.6.0", "windows")).toContain("winget upgrade");
  expect(pwshNotice("7.6.0", "v7.6.0", "windows")).toBeUndefined();
  expect(pwshNotice(undefined, "v7.6.0", "windows")).toBeUndefined();
});
test("refusal text is safe inside a PowerShell single-quoted string", async () => {
  const { windowsPowerShellRefusal } = await import("./pwshcheck.ts");
  expect(windowsPowerShellRefusal).not.toContain("'");
});

test("older than 7.6 LTS", () => {
  expect(belowLts("7.5.4")).toBe(true);
  expect(belowLts("7.4.13")).toBe(true);
  expect(belowLts("7.6.0")).toBe(false);
  expect(belowLts("7.6.0-preview.1")).toBe(false);
  expect(belowLts("7.10.1")).toBe(false);
  expect(belowLts("5.1.26100")).toBe(true);
});
test("LTS advice", () => {
  expect(pwshLtsAdvice("7.5.4", "windows")).toContain("winget upgrade");
  expect(pwshLtsAdvice("7.6.1", "windows")).toBeUndefined();
  expect(pwshLtsAdvice(undefined, "windows")).toContain("winget install");
  expect(pwshLtsAdvice(undefined, "linux")).toBeUndefined();
});

test("Terminal default profile", () => {
  expect(
    defaultsToWindowsPowerShell(
      '{ // c\n "defaultProfile": "{61C54BBD-C2C6-5271-96E7-009A87FF44BF}", "profiles": {} }',
    ),
  ).toBe(true);
  expect(
    defaultsToWindowsPowerShell(
      '{ "defaultProfile": "{574e775e-4f2a-5b96-ac1e-a2962a402336}" }',
    ),
  ).toBe(false);
  expect(defaultsToWindowsPowerShell("{}")).toBe(false);
});
