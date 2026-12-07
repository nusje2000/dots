import { describe, expect, it } from "bun:test";
import { parseLine, plainText, toRows } from "./screen.ts";

const ESC = "\x1b";
const link = (url: string, label: string) => `${ESC}]8;;${url}${ESC}\\${label}${ESC}]8;;${ESC}\\`;

describe("parseLine", () => {
  it("keeps plain text as one cell per character", () => {
    const cells = parseLine("ab c");
    expect(plainText(cells)).toBe("ab c");
    expect(cells.map((c) => c.style)).toEqual(["", "", "", ""]);
  });

  it("accumulates SGR until a reset", () => {
    const cells = parseLine(`${ESC}[31ma${ESC}[1mb${ESC}[0mc${ESC}[0;32md`);
    expect(cells.map((c) => c.style)).toEqual([
      `${ESC}[31m`,
      `${ESC}[31m${ESC}[1m`,
      "",
      `${ESC}[0;32m`,
    ]);
  });

  it("attaches OSC 8 targets to the label cells only", () => {
    const cells = parseLine(`x ${link("https://example.com/pr/42", "PR #42")} y`);
    expect(plainText(cells)).toBe("x PR #42 y");
    expect(cells.map((c) => c.link)).toEqual([
      null,
      null,
      ...Array(6).fill("https://example.com/pr/42"),
      null,
      null,
    ]);
  });

  it("accepts BEL-terminated OSC 8", () => {
    const cells = parseLine(`${ESC}]8;id=1;https://a.b\x07ok${ESC}]8;;\x07`);
    expect(cells.map((c) => c.link)).toEqual(["https://a.b", "https://a.b"]);
  });

  it("measures wide characters", () => {
    expect(parseLine("a界").map((c) => c.width)).toEqual([1, 2]);
  });
});

describe("toRows", () => {
  it("wraps a joined line at the pane width and keeps cell offsets", () => {
    const rows = toRows([parseLine("abcdef"), parseLine("gh")], 4);
    expect(rows.map((r) => [r.line, r.offset, plainText(r.cells)])).toEqual([
      [0, 0, "abcd"],
      [0, 4, "ef"],
      [1, 0, "gh"],
    ]);
  });

  it("moves a wide character that does not fit to the next row", () => {
    const rows = toRows([parseLine("abc界")], 4);
    expect(rows.map((r) => plainText(r.cells))).toEqual(["abc", "界"]);
  });

  it("keeps empty lines and every row of history", () => {
    const rows = toRows([parseLine(""), parseLine("a"), parseLine("b")], 4);
    expect(rows.map((r) => plainText(r.cells))).toEqual(["", "a", "b"]);
  });
});
