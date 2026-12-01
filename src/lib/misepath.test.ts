import { expect, test } from "bun:test";
import { join } from "node:path";
import { miseDataDir } from "./misepath";

const home = join("/", "home", "u");

test("XDG_DATA_HOME wins when absolute", () => {
  const xdg = join("/", "data");
  expect(miseDataDir({ XDG_DATA_HOME: xdg }, home, true)).toBe(
    join(xdg, "mise"),
  );
});

test("Windows uses LOCALAPPDATA without XDG_DATA_HOME", () => {
  const local = join("/", "local");
  expect(miseDataDir({ LOCALAPPDATA: local }, home, true)).toBe(
    join(local, "mise"),
  );
});

test("other platforms and missing LOCALAPPDATA use ~/.local/share", () => {
  const local = join("/", "local");
  expect(miseDataDir({ LOCALAPPDATA: local }, home, false)).toBe(
    join(home, ".local", "share", "mise"),
  );
  expect(miseDataDir({}, home, true)).toBe(
    join(home, ".local", "share", "mise"),
  );
});
