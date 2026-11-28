import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyFileStep,
  applySteps,
  isFileStep,
  isWindows,
  planContent,
  planDirectory,
  planDownload,
  planRemove,
  sha256Hex,
  stripBlocks,
  upsertBlock,
  writeAtomic,
  type FileStep,
} from "./steps.ts";

const root = mkdtempSync(join(tmpdir(), "steps-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const mode = (path: string): number => statSync(path).mode & 0o777;

describe("content steps converge", () => {
  test("a missing file is planned, applied, and then nothing is planned", async () => {
    const path = join(root, "a", "b.txt");
    const first = await planContent("file", path, "hello\n", 0o644, "b");
    expect(first).toEqual([
      {
        kind: "file",
        path,
        content: "hello\n",
        mode: 0o644,
        label: "b",
        create: true,
      },
    ]);
    await applySteps(first);
    expect(readFileSync(path, "utf8")).toBe("hello\n");
    expect(await planContent("file", path, "hello\n", 0o644, "b")).toEqual([]);
    const changed = await planContent("file", path, "bye\n", 0o644, "b");
    expect(changed[0]?.create).toBe(false);
  });
  test.skipIf(isWindows)(
    "a file's mode is converged, a block keeps the mode the user chose",
    async () => {
      const path = join(root, "modes.txt");
      writeFileSync(path, "x", { mode: 0o600 });
      expect((await planContent("file", path, "x", 0o644, "m")).length).toBe(1);
      expect(await planContent("block", path, "x", 0o644, "m")).toEqual([]);
      const edit = await planContent("block", path, "y", 0o644, "m");
      expect(edit[0]?.mode).toBe(0o600);
      await applySteps(edit);
      expect(mode(path)).toBe(0o600);
    },
  );
  test("writeAtomic follows a symlink and leaves no temporary file", async () => {
    const real = join(root, "real.txt");
    writeFileSync(real, "old");
    const link = join(root, "link.txt");
    const { symlinkSync, readdirSync, lstatSync } = await import("node:fs");
    try {
      symlinkSync(real, link);
    } catch {
      return; // symlinks need privileges on some Windows setups
    }
    await writeAtomic(link, "new", 0o644);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf8")).toBe("new");
    expect(readdirSync(root).some((f) => f.endsWith(".tmp"))).toBe(false);
  });
});

describe("directories and removal", () => {
  test("a directory is planned once", async () => {
    const path = join(root, "dir");
    const plan = await planDirectory(path, 0o700, "dir");
    expect(plan).toHaveLength(1);
    await applySteps(plan);
    expect(await planDirectory(path, 0o700, "dir")).toEqual([]);
  });
  test("remove is planned only while the path exists", async () => {
    const path = join(root, "gone.txt");
    expect(await planRemove(path, "gone")).toEqual([]);
    writeFileSync(path, "x");
    const plan = await planRemove(path, "gone");
    await applySteps(plan);
    expect(await planRemove(path, "gone")).toEqual([]);
  });
  test("isFileStep tells file steps from others", () => {
    expect(isFileStep({ kind: "remove" })).toBe(true);
    expect(isFileStep({ kind: "tools" })).toBe(false);
  });
});

describe("pinned downloads", () => {
  const body = new TextEncoder().encode("pinned bytes\n");
  let hits = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      hits++;
      return new URL(request.url).pathname === "/missing"
        ? new Response("no", { status: 404 })
        : new Response(body);
    },
  });
  const base = `http://127.0.0.1:${server.port}`;
  afterAll(() => void server.stop(true));

  test("verified, cached, installed, and then converged", async () => {
    const path = join(root, "bin", "tool");
    const cache = join(root, "cache", "tool");
    const plan = await planDownload(
      `${base}/tool`,
      sha256Hex(body),
      cache,
      path,
      0o755,
      "tool",
    );
    expect(plan).toHaveLength(1);
    await applySteps(plan);
    expect(readFileSync(path, "utf8")).toBe("pinned bytes\n");
    expect(
      await planDownload(
        `${base}/tool`,
        sha256Hex(body),
        cache,
        path,
        0o755,
        "tool",
      ),
    ).toEqual([]);
    // Reinstalling from the cache needs no network.
    rmSync(path);
    const before = hits;
    await applySteps(
      await planDownload(
        `${base}/tool`,
        sha256Hex(body),
        cache,
        path,
        0o755,
        "tool",
      ),
    );
    expect(hits).toBe(before);
    expect(readFileSync(path, "utf8")).toBe("pinned bytes\n");
  });
  test("a checksum mismatch installs nothing", async () => {
    const path = join(root, "bin", "bad");
    const step: FileStep = {
      kind: "download",
      url: `${base}/tool`,
      sha256: "0".repeat(64),
      cache: join(root, "cache", "bad"),
      path,
      mode: 0o755,
      label: "bad",
      create: true,
    };
    await expect(applyFileStep(step)).rejects.toThrow("checksum mismatch");
    expect(await planRemove(path, "bad")).toEqual([]);
  });
  test("a failed download says so", async () => {
    const step: FileStep = {
      kind: "download",
      url: `${base}/missing`,
      sha256: "0".repeat(64),
      cache: join(root, "cache", "m"),
      path: join(root, "bin", "m"),
      mode: 0o755,
      label: "m",
      create: true,
    };
    await expect(applyFileStep(step)).rejects.toThrow("HTTP 404");
  });
});

describe("marked blocks", () => {
  const begin = "# >>> demo >>>";
  const end = "# <<< demo <<<";
  const block = `${begin}\nnew\n${end}`;
  test("added, replaced in place, and stable", () => {
    const added = upsertBlock("before\n", begin, end, block);
    expect(added).toBe(`before\n${block}\n`);
    const replaced = upsertBlock(
      `before\n${begin}\nold\n${end}\nafter\n`,
      begin,
      end,
      block,
    );
    expect(replaced).toBe(`before\n${block}\nafter\n`);
    expect(upsertBlock(replaced, begin, end, block)).toBe(replaced);
  });
  test("a JSON object gets the block inside its braces", () => {
    const out = upsertBlock('{"a":1}', begin, end, block, "object");
    expect(out.startsWith("{\n# >>> demo >>>")).toBe(true);
    expect(upsertBlock("", begin, end, block, "object")).toContain("{");
    expect(() => upsertBlock("[1]", begin, end, block, "object")).toThrow();
  });
  test("damaged markers throw instead of guessing", () => {
    expect(() =>
      upsertBlock(`${begin}\nonly begin\n`, begin, end, block),
    ).toThrow("Damaged");
    expect(() => upsertBlock(`${end}\n${begin}\n`, begin, end, block)).toThrow(
      "Damaged",
    );
  });
  test("stripBlocks removes whole blocks and counts them", () => {
    const text = `a\n${block}\nb\n${block}\nc`;
    expect(stripBlocks(text, /^# >>> demo >>>$/)).toEqual({
      text: "a\nb\nc",
      removed: 2,
    });
    expect(stripBlocks(`${begin}\nunclosed`, /^# >>> demo >>>$/).removed).toBe(
      0,
    );
  });
});
