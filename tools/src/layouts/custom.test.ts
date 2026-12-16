import { describe, expect, it } from "bun:test";
import { checksum, splitSizes, twoRows } from "./custom.ts";

describe("checksum", () => {
  it("matches the checksum tmux printed for a live layout", () => {
    expect(checksum("491x89,0,0[491x44,0,0{245x44,0,0,476,245x44,246,0,541},491x44,0,45{245x44,0,45,509,245x44,246,45,495}]")).toBe(
      "4439",
    );
  });
});

describe("splitSizes", () => {
  it.each([
    [89, 2, [44, 44]],
    [100, 3, [33, 33, 32]],
    [10, 1, [10]],
  ])("splits %p into %p parts leaving a border between each", (total, parts, sizes) => {
    expect(splitSizes(total, parts)).toEqual(sizes);
  });
});

describe("twoRows", () => {
  it("reproduces the layout tmux made for a 2x2 grid", () => {
    expect(twoRows(491, 89, [476, 541, 509, 495])).toBe(
      "4439,491x89,0,0[491x44,0,0{245x44,0,0,476,245x44,246,0,541},491x44,0,45{245x44,0,45,509,245x44,246,45,495}]",
    );
  });

  it.each([
    [[1], "100x40,0,0,1"],
    [[1, 2], "100x40,0,0[100x20,0,0,1,100x19,0,21,2]"],
    [[1, 2, 3], "100x40,0,0[100x20,0,0{50x20,0,0,1,49x20,51,0,2},100x19,0,21,3]"],
    [[1, 2, 3, 4, 5], "100x40,0,0[100x20,0,0{33x20,0,0,1,33x20,34,0,2,32x20,68,0,3},100x19,0,21{50x19,0,21,4,49x19,51,21,5}]"],
  ])("lays out panes %p with the extra pane on top", (ids, body) => {
    expect(twoRows(100, 40, ids).split(",").slice(1).join(",")).toBe(body);
  });
});
