import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  finishSession,
  listSessions,
  restoreSession,
  saveBefore,
  startSession,
} from "./undo";

const temp = () => mkdtempSync(join(tmpdir(), "ws-undo-"));

test("a changed file comes back and a created file goes away", async () => {
  const root = temp();
  const work = temp();
  const changed = join(work, "a.txt");
  const created = join(work, "b.txt");
  writeFileSync(changed, "old");
  const session = await startSession(join(root, "undo"));
  await saveBefore(session, changed);
  writeFileSync(changed, "new");
  await saveBefore(session, created);
  writeFileSync(created, "made");
  await saveBefore(session, changed); // second save of one path is ignored
  await finishSession(join(root, "undo"), session);
  const [name] = await listSessions(join(root, "undo"));
  expect(name).toBeDefined();
  const restored = await restoreSession(join(root, "undo"), name ?? "");
  expect(restored).toHaveLength(2);
  expect(readFileSync(changed, "utf8")).toBe("old");
  expect(existsSync(created)).toBe(false);
  expect(await listSessions(join(root, "undo"))).toEqual([]);
});

test("a run that changed nothing leaves no record", async () => {
  const root = join(temp(), "undo");
  const session = await startSession(root);
  await finishSession(root, session);
  expect(await listSessions(root)).toEqual([]);
});

test("only the newest runs are kept", async () => {
  const root = join(temp(), "undo");
  const file = join(temp(), "f");
  for (let i = 0; i < 4; i++) {
    writeFileSync(file, String(i));
    const s = await startSession(root, new Date(Date.UTC(2026, 0, 1 + i)));
    await saveBefore(s, file);
    await finishSession(root, s, 2);
  }
  expect(await listSessions(root)).toHaveLength(2);
});
