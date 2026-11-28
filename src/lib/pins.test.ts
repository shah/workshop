import { afterAll, describe, expect, test } from "bun:test";
import {
  check,
  isOlder,
  latestOf,
  releasePage,
  statusOf,
  versionFromTag,
  type Fetcher,
  type Pin,
} from "./pins.ts";

const bun: Pin = {
  name: "bun",
  version: "1.4.4",
  source: { kind: "github", repo: "oven-sh/bun", tagPrefix: "bun-v" },
  checksums: "SHASUMS256.txt",
};
const mise: Pin = {
  name: "mise",
  version: "2026.11.14",
  source: { kind: "github", repo: "jdx/mise", tagPrefix: "v" },
  checksums: "SHASUMS256.txt",
};
const commander: Pin = {
  name: "commander",
  version: "12.1.0",
  source: { kind: "npm", name: "commander" },
  checksums: "the lockfile",
};

describe("versions", () => {
  test("isOlder compares numbers, not text", () => {
    expect(isOlder("1.4.4", "1.4.5")).toBe(true);
    expect(isOlder("1.9.0", "1.10.0")).toBe(true);
    expect(isOlder("2026.9.1", "2026.11.14")).toBe(true);
    expect(isOlder("1.4.4", "1.4.4")).toBe(false);
    expect(isOlder("2.0", "1.99.99")).toBe(false);
  });
  test("tags", () => {
    expect(versionFromTag("bun-v1.4.5", "bun-v")).toBe("1.4.5");
    expect(versionFromTag("v2026.11.14", "v")).toBe("2026.11.14");
    expect(versionFromTag("canary", "bun-v")).toBeUndefined();
    expect(versionFromTag("v1.0.0-rc1", "v")).toBeUndefined();
  });
  test("release pages", () => {
    expect(releasePage(bun)).toBe(
      "https://github.com/oven-sh/bun/releases/tag/bun-v1.4.4",
    );
    expect(releasePage(commander)).toBe(
      "https://www.npmjs.com/package/commander/v/12.1.0",
    );
  });
});

describe("checking", () => {
  const answers: Record<string, unknown> = {
    "https://api.github.com/repos/oven-sh/bun/releases/latest": {
      tag_name: "bun-v1.5.0",
    },
    "https://api.github.com/repos/jdx/mise/releases/latest": {
      tag_name: "v2026.11.14",
    },
    "https://registry.npmjs.org/commander/latest": { version: "14.0.1" },
  };
  const seen: Array<Record<string, string>> = [];
  const fetcher: Fetcher = async (url, init) => {
    seen.push(init.headers);
    const body = answers[url];
    return body === undefined
      ? new Response("no", { status: 404 })
      : Response.json(body);
  };
  afterAll(() => undefined);

  test("offline lists the pins and checks nothing", async () => {
    const out = await check([bun], { online: false, fetcher });
    expect(out[0]).toMatchObject({
      name: "bun",
      pinned: "1.4.4",
      latest: undefined,
      behind: undefined,
      error: undefined,
    });
    expect(seen).toHaveLength(0);
  });
  test("online says which pins are behind, and sends no credentials", async () => {
    const out = await check([bun, mise, commander], { online: true, fetcher });
    expect(out.map((s) => [s.name, s.latest, s.behind])).toEqual([
      ["bun", "1.5.0", true],
      ["mise", "2026.11.14", false],
      ["commander", "14.0.1", true],
    ]);
    expect(
      seen.every(
        (h) =>
          h["authorization"] === undefined &&
          h["user-agent"] === "workshop-pins",
      ),
    ).toBe(true);
    expect(out[0]?.bump).toContain("SHASUMS256.txt");
  });
  test("a failed lookup is reported on that pin only", async () => {
    const unknown: Pin = {
      ...bun,
      name: "gone",
      source: { kind: "github", repo: "x/gone", tagPrefix: "v" },
    };
    const out = await check([unknown, bun], { online: true, fetcher });
    expect(out[0]).toMatchObject({ behind: undefined });
    expect(out[0]?.error).toContain("HTTP 404");
    expect(out[1]?.behind).toBe(true);
  });
  test("odd answers are unknown, not crashes", async () => {
    const odd: Fetcher = async () => Response.json({ tag_name: "nightly" });
    expect(await latestOf(bun, odd)).toMatchObject({ kind: "unknown" });
    const notObject: Fetcher = async () => Response.json([1]);
    expect(await latestOf(bun, notObject)).toMatchObject({ kind: "unknown" });
    const boom: Fetcher = async () => {
      throw new Error("offline");
    };
    expect(await latestOf(commander, boom)).toEqual({
      kind: "unknown",
      why: "offline",
    });
    expect(statusOf(bun, { kind: "version", version: "1.4.4" }).behind).toBe(
      false,
    );
  });
});
