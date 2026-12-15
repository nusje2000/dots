import { describe, expect, it } from "bun:test";
import { checksum } from "./custom.ts";
import { equalize, parseLayout } from "./tree.ts";

const body = (layout: string) => layout.split(",").slice(1).join(",");

describe("parseLayout", () => {
  it("parses nested splits with the checksum prefix", () => {
    expect(parseLayout("4439,491x89,0,0[491x44,0,0{245x44,0,0,476,245x44,246,0,541},491x44,0,45,509]")).toEqual({
      ok: true,
      value: {
        kind: "topbottom",
        children: [
          { kind: "leftright", children: [{ kind: "pane", id: 476 }, { kind: "pane", id: 541 }] },
          { kind: "pane", id: 509 },
        ],
      },
    });
  });

  it.each(["", "abcd,10x10,0,0", "10x10,0,0{5x10,0,0,1", "10x10,0,0,1junk"])("rejects %p", (input) => {
    expect(parseLayout(input).ok).toBe(false);
  });
});

describe("equalize", () => {
  it("evens four columns where two are split into rows", () => {
    const skewed = "100x40,0,0{10x40,0,0,1,50x40,11,0[50x5,11,0,2,50x34,11,6,3],20x40,62,0,4,17x40,83,0[17x30,83,0,5,17x9,83,31,6]}";
    const parsed = parseLayout(skewed);
    const tree = parsed.ok ? parsed.value : undefined;
    expect(tree).toBeDefined();
    expect(body(equalize(100, 40, tree ?? { kind: "pane", id: 0 }))).toBe(
      "100x40,0,0{25x40,0,0,1,24x40,26,0[24x20,26,0,2,24x19,26,21,3],24x40,51,0,4,24x40,76,0[24x20,76,0,5,24x19,76,21,6]}",
    );
  });

  it("prefixes the tmux checksum of the body", () => {
    const layout = equalize(100, 40, { kind: "pane", id: 7 });
    expect(layout).toBe(`${checksum("100x40,0,0,7")},100x40,0,0,7`);
  });
});
