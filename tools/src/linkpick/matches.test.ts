import { describe, expect, it } from "bun:test";
import type { Tracker } from "./config.ts";
import { type Choice, findCandidates, fromChoices, isPreviewable } from "./matches.ts";
import { parseLine } from "./screen.ts";

const ESC = "\x1b";
const link = (url: string, label: string) => `${ESC}]8;;${url}${ESC}\\${label}${ESC}]8;;${ESC}\\`;

const find = (...lines: string[]) => findCandidates(lines.map(parseLine));

describe("findCandidates", () => {
  it.each([
    ["see https://example.com/a?b=1.", "https://example.com/a?b=1"],
    ["(https://example.com/x)", "https://example.com/x"],
    ["https://en.wikipedia.org/wiki/Foo_(bar), next", "https://en.wikipedia.org/wiki/Foo_(bar)"],
    ["<http://localhost:3000/path>", "http://localhost:3000/path"],
    ['"https://a.b/c"', "https://a.b/c"],
  ])("finds the url in %p", (line, url) => {
    expect(find(line).map((c) => c.target)).toEqual([{ kind: "url", url }]);
  });

  it.each([
    ["error in src/foo.ts:12:3 here", "src/foo.ts", 12, 3],
    ["./a/b.lua:7", "./a/b.lua", 7, null],
    ["~/x/y.tsx", "~/x/y.tsx", null, null],
    ["/abs/path/file.json:1", "/abs/path/file.json", 1, null],
    ["edit init.lua now", "init.lua", null, null],
    ["saved to ~/Downloads/report.pdf", "~/Downloads/report.pdf", null, null],
    ["screenshot ./shots/home.png.", "./shots/home.png", null, null],
  ])("finds the file in %p", (line, path, lineNo, col) => {
    expect(find(line).map((c) => c.target)).toEqual([{ kind: "file", path, line: lineNo, col }]);
  });

  it.each([["foo.tsx.bak"], ["version 1.2"], ["a.tsxy"]])("ignores %p", (line) => {
    expect(find(line)).toEqual([]);
  });

  it.each<[string, Tracker, string]>([
    ["fixed in #123.", "github", "123"],
    ["see (!42)", "gitlab", "42"],
    ["merged PR 123 today", "github", "123"],
    ["PR #77", "github", "77"],
    ["see MR 42.", "gitlab", "42"],
    ["MR !9", "gitlab", "9"],
    ["RIOT-741: fix it", "linear", "RIOT-741"],
    ["maarten/riot-741-fix-login", "linear", "riot-741"],
    ["see Riot-12.", "linear", "Riot-12"],
    ["branch CU-86c0abc_fix-login", "clickup", "86c0abc"],
    ["CU-123456 done", "clickup", "123456"],
  ])("finds the reference in %p", (line, tracker, id) => {
    expect(find(line).map((c) => c.target)).toEqual([{ kind: "ref", tracker, id }]);
  });

  it.each([["a1b2c3d"], ["commit 323208fb41ce3a32495f6c3bae2b5ad9f709a431 x"], ["(abc1234)"]])("finds the sha in %p", (line) => {
    expect(find(line).map((c) => c.target.kind)).toEqual(["sha"]);
  });

  it.each([
    ["&#123;"],
    ["a#12"],
    ["x!3"],
    ["!=4"],
    ["RIOT-741-2"],
    ["feature-riot-741"],
    ["#ab12cd34"],
    ["deadbeefcafe"],
    ["1234567890"],
    ["a1b2c3"],
    ["src/a1b2c3d4/x"],
  ])("finds no reference or sha in %p", (line) => {
    expect(find(line)).toEqual([]);
  });

  it.each([
    ["mail jane.doe+tag@example.co.uk now", "jane.doe+tag@example.co.uk"],
    ["Author: Maarten <m@riotbyte.com>", "m@riotbyte.com"],
    ["ping a_b@sub.domain.dev.", "a_b@sub.domain.dev"],
  ])("finds the email in %p", (line, address) => {
    expect(find(line).map((c) => c.target)).toEqual([{ kind: "email", address }]);
  });

  it.each([["lodash@4.17.21"], ["node_modules/@types/x"], ["git@github.com:o/r"]])("finds no email in %p", (line) => {
    expect(find(line).map((c) => c.target.kind)).not.toContain("email");
  });

  it.each([["APR 12"], ["xPR 3"], ["PR 12a"]])("finds no PR or MR reference in %p", (line) => {
    expect(find(line).map((c) => c.text)).not.toContain(line);
  });

  it("does not read a url fragment as a github reference", () => {
    expect(find("https://x.y/a#123").map((c) => c.target.kind)).toEqual(["url"]);
  });

  it("reports cell ranges and text", () => {
    expect(find("x src/a.ts y")).toEqual([
      { line: 0, start: 2, end: 10, text: "src/a.ts", target: { kind: "file", path: "src/a.ts", line: null, col: null } },
    ]);
  });

  it("prefers an OSC 8 link over text matches inside its label", () => {
    const found = find(`go ${link("https://github.com/o/r/pull/1", "see https://x.y/z.ts")} done`);
    expect(found.map((c) => [c.start, c.end, c.target])).toEqual([
      [3, 23, { kind: "url", url: "https://github.com/o/r/pull/1" }],
    ]);
  });

  it("turns file:// links into file targets", () => {
    const found = find(link("file:///Users/me/a%20b.ts", "a b.ts"));
    expect(found.map((c) => c.target)).toEqual([{ kind: "file", path: "/Users/me/a b.ts", line: null, col: null }]);
  });

  it("does not treat a path inside a url as a file", () => {
    expect(find("https://x.y/src/a.ts").map((c) => c.target.kind)).toEqual(["url"]);
  });

  it("orders matches by line then column", () => {
    const found = find("b.ts a.ts", "https://q.r");
    expect(found.map((c) => [c.line, c.start])).toEqual([
      [0, 0],
      [0, 5],
      [1, 0],
    ]);
  });
});

describe("isPreviewable", () => {
  it.each([
    ["a/report.pdf", true],
    ["photo.jpeg", true],
    ["scan.tiff", true],
    ["src/foo.ts", false],
    ["Makefile", false],
  ])("classifies %p", (path, expected) => {
    expect(isPreviewable(path)).toBe(expected);
  });
});

describe("fromChoices", () => {
  const choice = (label: string): Choice => ({ label, target: { kind: "preview", path: `/r/${label}` } });

  it.each<[Choice[], ReturnType<typeof fromChoices>]>([
    [[], null],
    [[choice("a.pdf")], { kind: "preview", path: "/r/a.pdf" }],
    [[choice("a.pdf"), choice("b/a.pdf")], { kind: "choice", options: [choice("a.pdf"), choice("b/a.pdf")] }],
  ])("collapses %#", (choices, expected) => {
    expect(fromChoices(choices)).toEqual(expected);
  });
});
