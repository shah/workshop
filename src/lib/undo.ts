/**
 * Undo for `workshop apply`: before apply changes a file, the old copy is saved under the
 * state folder, one folder per apply run. `workshop undo` puts the newest run back.
 * A file the run created is removed again; a file it changed or removed is restored.
 */
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

export type UndoEntry = {
  /** The file that apply touched. */
  path: string;
  /** The saved copy's name inside the run folder, or null when the file did not exist before. */
  saved: string | null;
};

export type UndoSession = {
  dir: string;
  entries: UndoEntry[];
};

const manifestName = "manifest.json";

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false,
  );
}

/** A run folder named by the time; the order of names is the order of runs. */
export function sessionName(now: Date): string {
  return now.toISOString().replaceAll(":", "-").replace(".", "-");
}

export async function startSession(
  undoRoot: string,
  now = new Date(),
): Promise<UndoSession> {
  const dir = join(undoRoot, sessionName(now));
  await mkdir(join(dir, "files"), { recursive: true });
  return { dir, entries: [] };
}

/** Remember `path` as it is now. Call before changing it; each path is saved once per run. */
export async function saveBefore(
  session: UndoSession,
  path: string,
): Promise<void> {
  if (session.entries.some((e) => e.path === path)) return;
  if (!(await exists(path))) {
    session.entries.push({ path, saved: null });
  } else {
    const info = await lstat(path);
    if (!info.isFile()) return; // symlinks and folders are not saved
    const saved = String(session.entries.length);
    await copyFile(path, join(session.dir, "files", saved));
    session.entries.push({ path, saved });
  }
  await writeFile(
    join(session.dir, manifestName),
    JSON.stringify(session.entries, null, 2) + "\n",
  );
}

/** Drop a run that changed nothing, and keep only the newest `keep` runs. */
export async function finishSession(
  undoRoot: string,
  session: UndoSession,
  keep = 10,
): Promise<void> {
  if (!session.entries.length)
    await rm(session.dir, { recursive: true, force: true });
  const names = await listSessions(undoRoot);
  for (const name of names.slice(0, Math.max(0, names.length - keep)))
    await rm(join(undoRoot, name), { recursive: true, force: true });
}

/** Run folder names, oldest first. */
export async function listSessions(undoRoot: string): Promise<string[]> {
  const names = await readdir(undoRoot).catch(() => []);
  return names.filter((n) => /^\d{4}-/.test(n)).sort();
}

export async function readSession(
  undoRoot: string,
  name: string,
): Promise<UndoSession | undefined> {
  const dir = join(undoRoot, name);
  try {
    const parsed: unknown = JSON.parse(
      await readFile(join(dir, manifestName), "utf8"),
    );
    if (!Array.isArray(parsed)) return undefined;
    const entries: UndoEntry[] = [];
    for (const item of parsed) {
      if (
        typeof item === "object" &&
        item !== null &&
        "path" in item &&
        typeof item.path === "string" &&
        "saved" in item &&
        (item.saved === null || typeof item.saved === "string")
      )
        entries.push({ path: item.path, saved: item.saved });
    }
    return { dir, entries };
  } catch {
    return undefined;
  }
}

/** Put every file back, newest change first, then delete the run. Returns the paths it restored or removed. */
export async function restoreSession(
  undoRoot: string,
  name: string,
): Promise<string[]> {
  const session = await readSession(undoRoot, name);
  if (!session) throw new Error(`No undo record named ${name}.`);
  const done: string[] = [];
  for (const entry of [...session.entries].reverse()) {
    if (entry.saved === null) {
      await rm(entry.path, { force: true });
    } else {
      await mkdir(dirname(entry.path), { recursive: true });
      await copyFile(join(session.dir, "files", entry.saved), entry.path);
    }
    done.push(entry.path);
  }
  await rm(session.dir, { recursive: true, force: true });
  return done;
}
