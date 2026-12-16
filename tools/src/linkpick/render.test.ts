import { describe, expect, it } from "bun:test";
import { type Candidate, findCandidates, type RawTarget } from "./matches.ts";
import { bottomTop, CURRENT, follow, MATCH, render, statusRow } from "./render.ts";
import { parseLine, toRows } from "./screen.ts";
import { initialState, reduce } from "./state.ts";

const strip = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

const pathsAndUrls = (candidates: Candidate<RawTarget>[]): Candidate[] =>
  candidates.flatMap((c) => (c.target.kind === "url" || c.target.kind === "file" ? [{ ...c, target: c.target }] : []));

const setup = (lines: string[], width: number, height: number) => {
  const parsed = lines.map(parseLine);
  return { rows: toRows(parsed, width), state: initialState(pathsAndUrls(findCandidates(parsed))) };
};

describe("render", () => {
  it("paints the current match blue and the others red", () => {
    const { rows, state } = setup(["a.ts b.ts", "", "", ""], 20, 4);
    const frame = render(rows, state, 20, 4, 0);
    expect(frame).toContain(`${MATCH}a`);
    expect(frame).toContain(`${CURRENT}b`);
  });

  it("highlights a match on both rows it wraps across", () => {
    const { rows, state } = setup(["see https://example.com/x", "", "", ""], 10, 4);
    const lines = render(rows, state, 10, 4, 0).split("\r\n");
    expect(lines[0]).toContain(`${CURRENT}h`);
    expect(lines[1]).toMatch(new RegExp(`^.*${CURRENT.replace(/[[\]]/g, "\\$&")}`));
  });

  it("shows the real link target in the status line", () => {
    const { rows, state } = setup(["\x1b]8;;https://github.com/o/r/pull/7\x1b\\PR #7\x1b]8;;\x1b\\", "", "", ""], 60, 4);
    const lines = render(rows, state, 60, 4, 0).split("\r\n").map(strip);
    expect(lines[3]).toContain("1/1  https://github.com/o/r/pull/7");
  });

  it("moves the status line to the top when the current match is on the bottom row", () => {
    const { rows, state } = setup(["", "", "", "a.ts"], 40, 4);
    expect(statusRow(rows, state, 4, 0)).toBe(0);
  });

  it("explains the split choices when no nvim covers the file", () => {
    const { rows, state } = setup(["a.ts", "", "", ""], 80, 4);
    const target = { kind: "file" as const, path: "/x/a.ts", line: 3, col: null };
    const frame = render(rows, { ...state, mode: { kind: "noNvim", target, keep: false } }, 80, 4, 0);
    expect(strip(frame)).toContain("no nvim covers /x/a.ts:3");
  });

  it("shows the filter prompt", () => {
    const { rows, state } = setup(["a.ts b.ts", "", "", ""], 40, 4);
    const filtered = ["/", "b"].reduce((s, key) => reduce(s, key).state, state);
    expect(strip(render(rows, filtered, 40, 4, 0))).toContain("/b");
  });

  it("never draws more rows than the pane has", () => {
    const { rows, state } = setup(["a.ts"], 40, 3);
    expect(render(rows, state, 40, 3, 0).split("\r\n")).toHaveLength(3);
  });

  it("draws the rows from the viewport top", () => {
    const { rows, state } = setup(["old a.ts", "x", "y", "z", "new b.ts"], 40, 3);
    const lines = render(rows, state, 40, 3, 1).split("\r\n").map(strip);
    expect(lines[0]).toBe("x");
    expect(lines[1]).toBe("y");
  });
});

describe("follow", () => {
  const { rows, state } = setup(["a.ts", "1", "2", "3", "4", "5", "https://example.com/long", "b.ts"], 10, 3);
  const item = (index: number) => state.items[index];

  it("starts at the bottom of the history", () => {
    expect(bottomTop(rows, 3)).toBe(rows.length - 3);
  });

  it("keeps the viewport when the item is already visible", () => {
    expect(follow(rows, item(2), bottomTop(rows, 3), 3)).toBe(bottomTop(rows, 3));
  });

  it("scrolls up to an item above the viewport", () => {
    expect(follow(rows, item(0), bottomTop(rows, 3), 3)).toBe(0);
  });

  it("scrolls down so the whole wrapped item fits", () => {
    expect(follow(rows, item(1), 0, 3)).toBe(6);
  });

  it("keeps the viewport when there is no current item", () => {
    expect(follow(rows, undefined, 4, 3)).toBe(4);
  });
});
