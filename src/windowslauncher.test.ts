import { expect, test } from "bun:test";
import { windowsLauncher } from "./workshop";

const launcher = windowsLauncher({
  miseBinary: "C:\\Users\\A B\\.local\\share\\workshop\\bin\\mise.exe",
  miseShims: "C:\\Users\\A B\\AppData\\Local\\mise\\shims",
  installedScript: "C:\\Users\\A B\\.local\\share\\workshop\\workshop.ts",
});

test("the last command exits so cmd never reads a rewritten file", () => {
  const lines = launcher.split("\r\n").filter(Boolean);
  expect(lines.at(-1)).toEndWith("%* & exit /b");
});

test("the mise fallback exits with the real code, not a parse-time zero", () => {
  expect(launcher).not.toContain("%errorlevel%");
});

test("every path is quoted, so a space in a user name is safe", () => {
  expect(launcher).toContain(
    '"C:\\Users\\A B\\.local\\share\\workshop\\workshop.ts"',
  );
  expect(launcher).toMatch(/set "WORKSHOP_BUN=C:[^"]*A B[^"]*bun\.exe"/);
});
