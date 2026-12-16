import { describe, expect, it } from "bun:test";
import type { Candidate, Choice, OpenTarget } from "./matches.ts";
import { copyText, decodeKeys, type Effect, initialState, reduce, type State } from "./state.ts";

const url = (text: string, line: number): Candidate => ({ line, start: 0, end: text.length, text, target: { kind: "url", url: text } });
const file = (path: string, line: number): Candidate => ({
  line,
  start: 0,
  end: path.length,
  text: path,
  target: { kind: "file", path, line: null, col: null },
});

const items = [url("https://a.dev", 0), file("src/b.ts", 1), url("https://c.dev", 2)];

const option = (label: string) => ({ label, target: { kind: "file" as const, path: `/repo/${label}`, line: null, col: null } });

const options: [Choice, Choice, ...Choice[]] = [option("a/state.ts"), option("b/state.ts"), option("c/state.ts")];

const ambiguous: Candidate = { line: 0, start: 0, end: 8, text: "state.ts", target: { kind: "choice", options } };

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
    ["\x1b\r", ["shift-enter"]],
    ["\x1b[13;2u", ["shift-enter"]],
    ["\x1b[27;2;13~", ["shift-enter"]],
    ["\x1bj", ["esc", "j"]],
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
    expect(reduce(press(initialState(items), "k"), "enter").effect).toEqual({
      kind: "open",
      target: { kind: "file", path: "src/b.ts", line: null, col: null },
      keep: false,
    });
  });

  it.each<[string, Effect]>([
    ["enter", { kind: "open", target: { kind: "url", url: "https://c.dev" }, keep: false }],
    ["shift-enter", { kind: "open", target: { kind: "url", url: "https://c.dev" }, keep: true }],
    ["y", { kind: "copy", text: "https://c.dev", keep: false }],
    ["Y", { kind: "copy", text: "https://c.dev", keep: true }],
  ])("acts on %p", (key, effect) => {
    expect(reduce(initialState(items), key).effect).toEqual(effect);
  });

  it.each<[OpenTarget, string]>([
    [{ kind: "url", url: "https://a.dev" }, "https://a.dev"],
    [{ kind: "email", address: "a@b.dev" }, "a@b.dev"],
    [{ kind: "file", path: "/r/a.ts", line: 3, col: 4 }, "/r/a.ts:3:4"],
    [{ kind: "file", path: "/r/a.ts", line: null, col: null }, "/r/a.ts"],
    [{ kind: "preview", path: "/r/a.png" }, "/r/a.png"],
    [{ kind: "commit", sha: "abc1234def", root: "/r", gitDir: "/r/.git" }, "abc1234def"],
  ])("copies %p as %p", (target, text) => {
    expect(copyText(target)).toBe(text);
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
    const state = { ...initialState(items), mode: { kind: "noNvim" as const, target, keep: false } };
    expect(reduce(state, "w").effect).toEqual({ kind: "splitWindow", target, keep: false });
    expect(reduce(state, "s").effect).toEqual({ kind: "splitPane", target, keep: false });
    expect(reduce(state, "esc").state.mode).toEqual({ kind: "browse" });
    expect(reduce(state, "j").effect).toEqual({ kind: "none" });
  });

  it("enters choose mode on an ambiguous item", () => {
    expect(press(initialState([ambiguous]), "enter").mode).toEqual({
      kind: "choose",
      options,
      current: 0,
      act: { verb: "open", keep: false },
    });
  });

  it("returns to browse after a kept split", () => {
    const target = { kind: "file" as const, path: "src/b.ts", line: null, col: null };
    const step = reduce({ ...initialState(items), mode: { kind: "noNvim", target, keep: true } }, "w");
    expect(step.effect).toEqual({ kind: "splitWindow", target, keep: true });
    expect(step.state.mode).toEqual({ kind: "browse" });
  });

  it.each<[string, Effect, State["mode"]["kind"]]>([
    ["y", { kind: "copy", text: "/repo/b/state.ts", keep: false }, "choose"],
    ["Y", { kind: "copy", text: "/repo/b/state.ts", keep: true }, "browse"],
    ["shift-enter", { kind: "open", target: option("b/state.ts").target, keep: true }, "browse"],
  ])("applies %p to the picked option", (key, effect, mode) => {
    const step = reduce(press(initialState([ambiguous]), key, "j"), "enter");
    expect(step.effect).toEqual(effect);
    expect(step.state.mode.kind).toBe(mode);
  });

  it.each([
    [["enter"], "a/state.ts"],
    [["j", "enter"], "b/state.ts"],
    [["k", "enter"], "c/state.ts"],
    [["j", "j", "j", "enter"], "a/state.ts"],
    [["3"], "c/state.ts"],
  ])("picks with %p", (keys, label) => {
    const chosen = press(initialState([ambiguous]), "enter");
    const last = keys[keys.length - 1];
    const step = reduce(press(chosen, ...keys.slice(0, -1)), last);
    expect(step.effect).toEqual({ kind: "open", target: option(label).target, keep: false });
  });

  it.each([["esc"], ["q"]])("goes back to browse on %p", (key) => {
    expect(press(initialState([ambiguous]), "enter", key).mode).toEqual({ kind: "browse" });
  });

  it("ignores digits past the last option", () => {
    expect(reduce(press(initialState([ambiguous]), "enter"), "9").effect).toEqual({ kind: "none" });
  });
});
