import { describe, expect, it } from "bun:test";
import type { Candidate } from "./matches.ts";
import { decodeKeys, initialState, reduce, type State } from "./state.ts";

const url = (text: string, line: number): Candidate => ({ line, start: 0, end: text.length, text, target: { kind: "url", url: text } });
const file = (path: string, line: number): Candidate => ({
  line,
  start: 0,
  end: path.length,
  text: path,
  target: { kind: "file", path, line: null, col: null },
});

const items = [url("https://a.dev", 0), file("src/b.ts", 1), url("https://c.dev", 2)];

const press = (state: State, ...keys: string[]) => keys.reduce((s, key) => reduce(s, key).state, state);

describe("decodeKeys", () => {
  it.each([
    ["jk", ["j", "k"]],
    ["\x1b[A\x1b[B", ["up", "down"]],
    ["\x1bOA", ["up"]],
    ["\x1b", ["esc"]],
    ["\r", ["enter"]],
    ["\x7f", ["backspace"]],
    ["\x03", ["ctrl-c"]],
    ["\x0e\x10", ["down", "up"]],
  ])("decodes %p", (chunk, keys) => {
    expect(decodeKeys(chunk)).toEqual(keys);
  });
});

describe("reduce", () => {
  it("starts on the bottom-most item", () => {
    expect(initialState(items).current).toBe(2);
  });

  it.each([
    [["k"], 1],
    [["k", "k"], 0],
    [["k", "k", "k"], 2],
    [["j"], 0],
    [["up"], 1],
    [["g"], 0],
    [["g", "G"], 2],
  ])("moves with %p to %p", (keys, current) => {
    expect(press(initialState(items), ...keys).current).toBe(current);
  });

  it("opens the current item on enter", () => {
    expect(reduce(press(initialState(items), "k"), "enter").effect).toEqual({ kind: "open", item: items[1] });
  });

  it.each([["q"], ["esc"], ["ctrl-c"]])("quits on %p", (key) => {
    expect(reduce(initialState(items), key).effect).toEqual({ kind: "quit" });
  });

  it("filters while typing and snaps to the last visible item", () => {
    const state = press(initialState(items), "/", "a", ".", "d");
    expect(state.query).toBe("a.d");
    expect(state.current).toBe(0);
    expect(state.mode).toEqual({ kind: "filter" });
  });

  it("keeps the filter on enter and navigates only visible items", () => {
    const state = press(initialState(items), "/", "d", "e", "v", "enter", "k");
    expect(state.mode).toEqual({ kind: "browse" });
    expect(state.current).toBe(0);
    expect(press(state, "k").current).toBe(2);
  });

  it("clears the filter on esc", () => {
    const state = press(initialState(items), "/", "x", "y", "esc");
    expect(state.query).toBe("");
    expect(state.current).toBe(2);
  });

  it("has no current item when nothing matches", () => {
    const state = press(initialState(items), "/", "z", "z");
    expect(state.current).toBe(-1);
    expect(reduce(press(state, "enter"), "enter").effect).toEqual({ kind: "none" });
  });

  it("offers split choices when no nvim covers a file", () => {
    const target = { kind: "file" as const, path: "src/b.ts", line: null, col: null };
    const state = { ...initialState(items), mode: { kind: "noNvim" as const, target } };
    expect(reduce(state, "w").effect).toEqual({ kind: "splitWindow", target });
    expect(reduce(state, "s").effect).toEqual({ kind: "splitPane", target });
    expect(reduce(state, "esc").state.mode).toEqual({ kind: "browse" });
    expect(reduce(state, "j").effect).toEqual({ kind: "none" });
  });
});
