import { describe, expect, it } from "bun:test";
import { indexFiles, isBareRelative, parseLsFiles, suffixMatches } from "./repofiles.ts";

const files = indexFiles("/repo", [
  "CLAUDE.md",
  "tools/src/linkpick/state.ts",
  "tools/src/layouts/state.ts",
  "tools/src/linkpick.ts",
  "nvim/lua/nusje2000/linkpick.lua",
]);

describe("suffixMatches", () => {
  it.each([
    ["CLAUDE.md", ["CLAUDE.md"]],
    ["linkpick/state.ts", ["tools/src/linkpick/state.ts"]],
    ["state.ts", ["tools/src/linkpick/state.ts", "tools/src/layouts/state.ts"]],
    ["src/linkpick.ts", ["tools/src/linkpick.ts"]],
    ["tools/src/linkpick.ts", ["tools/src/linkpick.ts"]],
    ["pick/state.ts", []],
    ["missing.ts", []],
  ])("matches %p", (mention, expected) => {
    expect(suffixMatches(files, mention)).toEqual(expected);
  });
});

describe("isBareRelative", () => {
  it.each([
    ["state.ts", true],
    ["src/state.ts", true],
    [".github/ci.yml", true],
    ["./state.ts", false],
    ["../state.ts", false],
    ["/abs/state.ts", false],
    ["~/state.ts", false],
  ])("classifies %p", (path, expected) => {
    expect(isBareRelative(path)).toBe(expected);
  });
});

describe("parseLsFiles", () => {
  it("splits NUL-separated output and drops duplicates", () => {
    expect(parseLsFiles("a.ts\0b/c.ts\0a.ts\0")).toEqual(["a.ts", "b/c.ts"]);
  });
});
