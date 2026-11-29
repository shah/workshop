import { expect, test } from "bun:test";
import {
  fromGitHub,
  fromGitLab,
  offerable,
  parseJsonStream,
} from "./browse.ts";

test("paginated output is several JSON values back to back", () => {
  const text = '[{"a":"x]\\"y"},{"a":2}]\n[{"a":3}]\n{"a":4}';
  expect(parseJsonStream(text)).toEqual([
    { a: 'x]"y' },
    { a: 2 },
    { a: 3 },
    { a: 4 },
  ]);
  expect(parseJsonStream("")).toEqual([]);
});

test("GitHub and GitLab objects become the same shape; junk is skipped", () => {
  const gh = fromGitHub([
    {
      full_name: "acme/tools",
      clone_url: "https://github.com/acme/tools.git",
      archived: true,
      fork: false,
    },
    { nope: 1 },
    "x",
  ]);
  expect(gh).toEqual([
    {
      host: "github.com",
      path: "acme/tools",
      url: "https://github.com/acme/tools.git",
      archived: true,
      fork: false,
    },
  ]);
  const gl = fromGitLab([
    {
      path_with_namespace: "team/sub/app",
      http_url_to_repo: "https://gitlab.com/team/sub/app.git",
      forked_from_project: { id: 1 },
    },
  ]);
  expect(gl[0]).toMatchObject({
    path: "team/sub/app",
    fork: true,
    archived: false,
  });
});

test("the pick-list hides archived, forks, known and repeated repositories", () => {
  const make = (path: string, extra = {}) => ({
    host: "github.com" as const,
    path,
    url: `https://github.com/${path}.git`,
    archived: false,
    fork: false,
    ...extra,
  });
  const repos = [
    make("b/two"),
    make("a/one"),
    make("a/old", { archived: true }),
    make("a/fork", { fork: true }),
    make("a/known"),
    make("B/Two"),
  ];
  const known = new Set(["github.com/a/known"]);
  expect(
    offerable(repos, { archived: false, forks: false, known }).map(
      (r) => r.path,
    ),
  ).toEqual(["a/one", "b/two"]);
  expect(
    offerable(repos, { archived: true, forks: true, known }).map((r) => r.path),
  ).toEqual(["a/fork", "a/old", "a/one", "b/two"]);
});
