import { describe, expect, it } from "bun:test";
import { chooseNvim, nvimPidsUnder, type NvimInstance, parsePs, resolvePath } from "./nvim.ts";

const nvim = (paneId: string, cwd: string, extra: Partial<NvimInstance> = {}): NvimInstance => ({
  paneId,
  windowId: "@9",
  sessionId: "$9",
  activity: 0,
  cwd,
  socket: `/tmp/${paneId}`,
  ...extra,
});

const origin = { windowId: "@1", sessionId: "$1" };

describe("chooseNvim", () => {
  it("returns null when no instance covers the file", () => {
    expect(chooseNvim([nvim("%1", "/a/b")], "/a/c/x.ts", origin)).toBeNull();
  });

  it("does not treat a sibling with a shared prefix as an ancestor", () => {
    expect(chooseNvim([nvim("%1", "/a/b")], "/a/bc/x.ts", origin)).toBeNull();
  });

  it("prefers the deepest cwd", () => {
    const chosen = chooseNvim([nvim("%1", "/a"), nvim("%2", "/a/b"), nvim("%3", "/")], "/a/b/c/x.ts", origin);
    expect(chosen?.paneId).toBe("%2");
  });

  it.each([
    ["same window", [nvim("%1", "/a"), nvim("%2", "/a", { windowId: "@1" })], "%2"],
    ["same session", [nvim("%1", "/a"), nvim("%2", "/a", { sessionId: "$1" })], "%2"],
    ["most recent", [nvim("%1", "/a", { activity: 5 }), nvim("%2", "/a", { activity: 9 })], "%2"],
  ])("breaks ties by %s", (_, instances, expected) => {
    expect(chooseNvim(instances, "/a/x.ts", origin)?.paneId).toBe(expected);
  });
});

describe("nvimPidsUnder", () => {
  const tree = parsePs(["  10     1 /bin/zsh", "  20    10 nvim", "  21    20 /opt/homebrew/bin/nvim", "  30     1 nvim", "  40    10 node"].join("\n"));

  it("finds nvim processes below a pane's shell", () => {
    expect(nvimPidsUnder(tree, 10)).toEqual([20, 21]);
  });

  it("includes the pane process itself", () => {
    expect(nvimPidsUnder(tree, 30)).toEqual([30]);
  });
});

describe("resolvePath", () => {
  it.each([
    ["src/a.ts", "/repo/src/a.ts"],
    ["./a.ts", "/repo/a.ts"],
    ["../x/a.ts", "/x/a.ts"],
    ["/abs/a.ts", "/abs/a.ts"],
    ["~/a.ts", "/home/me/a.ts"],
  ])("resolves %p", (path, expected) => {
    expect(resolvePath(path, "/repo", "/home/me")).toBe(expected);
  });
});
