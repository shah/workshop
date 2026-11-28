/**
 * steps: an idempotent convergence engine for files.
 *
 * You describe the end state of some files as typed steps; `planContent`
 * returns only the steps that differ from what is on disk, and `applySteps`
 * writes them atomically. Running it twice changes nothing the second time.
 * The step kinds are a closed union, and every switch over them ends in
 * `assertNever`, so adding a kind is a compile error until each place that
 * handles steps handles it.
 *
 * One file, no dependencies beyond `node:` and Bun, and no knowledge of
 * workshop: copy it into any project that wants "plan, then apply".
 *
 * | kind        | what it converges                                          | mode on update   |
 * | ----------- | ---------------------------------------------------------- | ---------------- |
 * | `directory` | the folder exists                                          | set              |
 * | `file`      | the file has exactly this content                          | set              |
 * | `seed`      | the file exists (content only when it is created)          | set              |
 * | `block`     | a marked block inside a file the user also edits           | keeps the file's |
 * | `json-fill` | unset keys of a JSON file                                  | keeps the file's |
 * | `toml-fill` | unset keys of a TOML file                                  | keeps the file's |
 * | `remove`    | the path is gone                                           | n/a              |
 * | `download`  | a pinned file whose SHA-256 is verified before it is used  | set              |
 *
 * `seed`, `block`, `json-fill` and `toml-fill` steps carry the already merged
 * content: computing the merge (see `upsertBlock`) is the planner's job, and
 * this module only decides whether disk already matches it.
 */
import { createHash } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";

export const isWindows = process.platform === "win32";

export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}

// ---------------------------------------------------------------------------
// The step algebra
// ---------------------------------------------------------------------------

/** The step kinds whose content is a whole file. */
export const contentKinds = [
  "file",
  "seed",
  "block",
  "json-fill",
  "toml-fill",
] as const;
export type ContentKind = (typeof contentKinds)[number];

export const fileStepKinds = [
  "directory",
  ...contentKinds,
  "remove",
  "download",
] as const;

export interface DirectoryStep {
  readonly kind: "directory";
  readonly path: string;
  readonly mode: number;
  readonly label: string;
}

export interface ContentStep {
  readonly kind: ContentKind;
  readonly path: string;
  readonly content: string;
  readonly mode: number;
  readonly label: string;
  /** True when the file did not exist, so applying creates it. */
  readonly create: boolean;
}

export interface RemoveStep {
  readonly kind: "remove";
  readonly path: string;
  readonly label: string;
}

export interface DownloadStep {
  readonly kind: "download";
  readonly url: string;
  readonly sha256: string;
  /** Where the verified bytes are kept, so a re-run needs no network. */
  readonly cache: string;
  readonly path: string;
  readonly mode: number;
  readonly label: string;
  readonly create: boolean;
}

export type FileStep = DirectoryStep | ContentStep | RemoveStep | DownloadStep;

export const isFileStep = (step: { readonly kind: string }): boolean =>
  fileStepKinds.some((kind) => kind === step.kind);

// ---------------------------------------------------------------------------
// Reading the disk
// ---------------------------------------------------------------------------

export async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false,
  );
}

export async function readText(path: string): Promise<string | undefined> {
  return readFile(path, "utf8").catch(() => undefined);
}

/** The permission bits, or undefined where the platform has none worth comparing. */
export async function fileMode(path: string): Promise<number | undefined> {
  if (isWindows) return undefined;
  return stat(path).then(
    (s) => s.mode & 0o777,
    () => undefined,
  );
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function sha256Of(path: string): Promise<string | undefined> {
  try {
    // node:fs rejects for a missing file; Bun.file().arrayBuffer() never settled on Windows when the folder was missing.
    return sha256Hex(new Uint8Array(await readFile(path)));
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Writing the disk
// ---------------------------------------------------------------------------

/** Write a file atomically, following a symlink to its target so dotfile managers keep working. */
export async function writeAtomic(
  path: string,
  content: string | Uint8Array,
  mode: number,
): Promise<void> {
  let target = path;
  if (await exists(path)) target = await realpath(path);
  await mkdir(dirname(target), { recursive: true });
  const temporary = `${target}.steps-${process.pid}.tmp`;
  await writeFile(temporary, content, { mode });
  if (!isWindows) await chmod(temporary, mode);
  await rename(temporary, target);
}

/** Fetch a pinned file into the cache (reusing a verified copy), then install it. */
export async function download(step: DownloadStep): Promise<void> {
  let bytes: Uint8Array | undefined;
  if ((await sha256Of(step.cache)) === step.sha256)
    bytes = new Uint8Array(await Bun.file(step.cache).arrayBuffer());
  if (bytes === undefined) {
    const response = await fetch(step.url);
    if (!response.ok)
      throw new Error(
        `${step.label}: download failed (HTTP ${response.status}).`,
      );
    bytes = new Uint8Array(await response.arrayBuffer());
    if (sha256Hex(bytes) !== step.sha256)
      throw new Error(
        `${step.label}: checksum mismatch; nothing was installed.`,
      );
    await writeAtomic(step.cache, bytes, 0o644);
  }
  await writeAtomic(step.path, bytes, step.mode);
}

/** Apply one file step. */
export async function applyFileStep(step: FileStep): Promise<void> {
  switch (step.kind) {
    case "directory":
      await mkdir(step.path, { recursive: true, mode: step.mode });
      if (!isWindows && step.mode === 0o700) await chmod(step.path, step.mode);
      return;
    case "file":
    case "seed":
    case "block":
    case "json-fill":
    case "toml-fill":
      await writeAtomic(step.path, step.content, step.mode);
      return;
    case "remove":
      await rm(step.path, { force: true });
      return;
    case "download":
      await download(step);
      return;
    default:
      return assertNever(step);
  }
}

export async function applySteps(steps: readonly FileStep[]): Promise<void> {
  for (const step of steps) await applyFileStep(step);
}

// ---------------------------------------------------------------------------
// Planning: only what differs
// ---------------------------------------------------------------------------

/** Kinds that edit a file the user also owns: keep its permissions. */
const keepsMode = (kind: ContentKind): boolean =>
  kind === "block" || kind === "json-fill" || kind === "toml-fill";

/**
 * The step that makes `path` hold `content`, or none if it already does.
 * A `block`, `json-fill` or `toml-fill` keeps the mode the file has.
 */
export async function planContent(
  kind: ContentKind,
  path: string,
  content: string,
  mode: number,
  label: string,
): Promise<ContentStep[]> {
  const current = await readText(path);
  const currentMode = await fileMode(path);
  const wantedMode =
    keepsMode(kind) && currentMode !== undefined ? currentMode : mode;
  if (
    current === content &&
    (currentMode === undefined || currentMode === wantedMode)
  )
    return [];
  return [
    {
      kind,
      path,
      content,
      mode: wantedMode,
      label,
      create: current === undefined,
    },
  ];
}

/** The step that creates a directory, or none if it is there with the right mode. */
export async function planDirectory(
  path: string,
  mode: number,
  label: string,
): Promise<DirectoryStep[]> {
  const present = await stat(path).then(
    (s) => s.isDirectory(),
    () => false,
  );
  const current = present ? await fileMode(path) : undefined;
  if (present && (current === undefined || current === mode)) return [];
  return [{ kind: "directory", path, mode, label }];
}

/** The step that removes a path, or none if it is already gone. */
export async function planRemove(
  path: string,
  label: string,
): Promise<RemoveStep[]> {
  return (await exists(path)) ? [{ kind: "remove", path, label }] : [];
}

/** One download step for a pinned file that is missing or is not the pinned build. */
export async function planDownload(
  url: string,
  sha256: string,
  cache: string,
  path: string,
  mode: number,
  label: string,
): Promise<DownloadStep[]> {
  const current = await sha256Of(path);
  const currentMode = await fileMode(path);
  if (current === sha256 && (currentMode === undefined || currentMode === mode))
    return [];
  return [
    {
      kind: "download",
      url,
      sha256,
      cache,
      path,
      mode,
      label,
      create: current === undefined,
    },
  ];
}

// ---------------------------------------------------------------------------
// Marked blocks
// ---------------------------------------------------------------------------

/** Insert or replace one marked block. Throws on damaged markers rather than guessing. */
export function upsertBlock(
  content: string,
  begin: string,
  end: string,
  block: string,
  within?: "object",
): string {
  const lines = content.split("\n");
  const first = lines.indexOf(begin);
  const last = lines.indexOf(end);
  if (first === -1 && last === -1 && within === "object") {
    // A JSON (or JSONC) object: the block goes just inside the opening brace.
    const source = content.trim() === "" ? "{\n}\n" : content;
    const open = source.indexOf("{");
    if (open < 0 || !source.trimEnd().endsWith("}"))
      throw new Error("Expected a JSON object to add a managed block to.");
    return `${source.slice(0, open + 1)}\n${block}\n${source.slice(open + 1).replace(/^\r?\n/, "")}`;
  }
  if (first === -1 && last === -1) {
    const separator = content === "" || content.endsWith("\n") ? "" : "\n";
    return `${content}${separator}${block}\n`;
  }
  if (
    first < 0 ||
    last <= first ||
    lines.lastIndexOf(begin) !== first ||
    lines.lastIndexOf(end) !== last
  )
    throw new Error(
      `Damaged managed block (${begin}). Fix it by hand, then re-run.`,
    );
  return [...lines.slice(0, first), block, ...lines.slice(last + 1)].join("\n");
}

/**
 * The text without the marked blocks whose opening line matches `begin`
 * (the closing line is the opening line with `>>>` turned into `<<<`), and
 * how many were removed.
 */
export function stripBlocks(
  content: string,
  begin: RegExp,
): { text: string; removed: number } {
  const lines = content.split("\n");
  const kept: string[] = [];
  let removed = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (begin.test(line)) {
      const end = line.replace(">>>", "<<<").replace(">>>", "<<<");
      const last = lines.indexOf(end, i + 1);
      if (last > i) {
        i = last;
        removed++;
        continue;
      }
    }
    kept.push(line);
  }
  return { text: kept.join("\n"), removed };
}
