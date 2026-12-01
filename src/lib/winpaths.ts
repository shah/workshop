import { posix, win32 } from "node:path";

/** Names Windows reserves for devices, with or without an extension. */
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Why one path segment cannot be a Windows file or folder name, or undefined when it can. */
export function segmentProblem(segment: string): string | undefined {
  if (segment === "" || segment === "." || segment === "..")
    return `"${segment}" is not a folder name`;
  if (reserved.test(segment))
    return `${segment} is a name Windows reserves for a device`;
  if (/[. ]$/.test(segment)) return `${segment} ends with a dot or a space`;
  if (/[<>:"|?*\u0000-\u001f]/.test(segment))
    return `${segment} has a character Windows does not allow`;
  if (segment.length > 255) return `${segment} is longer than 255 characters`;
  if (segment !== segment.normalize("NFC"))
    return `${segment} is not in Unicode NFC form`;
  return undefined;
}

/** The first problem with a repository's path segments or its full path, or undefined. */
export function windowsPathProblem(
  segments: readonly string[],
  fullPath: string,
): string | undefined {
  for (const s of segments) {
    const why = segmentProblem(s);
    if (why) return why;
  }
  // 259 is MAX_PATH less its terminator; `core.longpaths` and LongPathsEnabled lift it for Git only.
  if (fullPath.length > 259)
    return `the path is ${fullPath.length} characters, over the Windows limit of 259`;
  return undefined;
}

/** Entries whose paths differ only by case: Windows treats them as one folder. Returns each later duplicate. */
export function caseCollisions(paths: readonly string[]): string[] {
  const seen = new Map<string, string>();
  const dupes: string[] = [];
  for (const p of paths) {
    const key = p.toLowerCase();
    const first = seen.get(key);
    if (first === undefined) seen.set(key, p);
    else if (first !== p) dupes.push(p);
  }
  return dupes;
}

type Env = Record<string, string | undefined>;

/**
 * The OneDrive folder a path is inside, or undefined. It uses the folders OneDrive
 * announces in the environment (OneDrive, OneDriveConsumer, OneDriveCommercial) and the
 * `OneDrive` / `OneDrive - Company` folder names.
 */
export function insideOneDrive(path: string, env: Env): string | undefined {
  const norm = (p: string) =>
    win32
      .normalize(p)
      .replace(/[\\/]+$/, "")
      .toLowerCase();
  const target = norm(path);
  for (const name of ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]) {
    const folder = env[name];
    if (!folder) continue;
    const f = norm(folder);
    if (target === f || target.startsWith(f + "\\")) return folder;
  }
  const parts = path.split(/[\\/]/);
  const at = parts.findIndex((part) => /^OneDrive( - .+)?$/i.test(part));
  if (at < 0) return undefined;
  const sep = path.includes("\\") ? "\\" : posix.sep;
  return parts.slice(0, at + 1).join(sep);
}
