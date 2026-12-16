import { describe, expect, it } from "bun:test";
import { buildConfig, confCandidates, type Forge, parseConf, parseForge, parseRemote, refUrl, type Tracker } from "./config.ts";

const config = (conf: string, remote: Forge | null = null) => buildConfig(parseConf(conf), remote);

const ref = (tracker: Tracker, id: string) => ({ kind: "ref" as const, tracker, id });

describe("parseConf", () => {
  it("reads trimmed key/value pairs, unquotes values and lets later keys win", () => {
    const conf = parseConf('# comment\n color = #fff \nprefix = "x y"\nnoise\ncolor=red\n');
    expect([...conf]).toEqual([
      ["color", "red"],
      ["prefix", "x y"],
    ]);
  });
});

describe("parseRemote", () => {
  it.each([
    ["git@github.com:owner/repo.git", { host: "github.com", path: "owner/repo" }],
    ["https://github.com/owner/repo", { host: "github.com", path: "owner/repo" }],
    ["ssh://git@gitlab.example.com:2222/group/sub/proj.git", { host: "gitlab.example.com", path: "group/sub/proj" }],
    ["https://user@gitlab.com/group/proj.git/", { host: "gitlab.com", path: "group/proj" }],
  ])("parses %p", (remote, expected) => {
    expect(parseRemote(remote)).toEqual(expected);
  });

  it.each([["/local/path"], ["nonsense"], ["git@host:onlyone"]])("rejects %p", (remote) => {
    expect(parseRemote(remote)).toBeNull();
  });
});

describe("parseForge", () => {
  it.each([
    ["owner/repo", { host: "github.com", path: "owner/repo" }],
    ["git.example.com/group/sub/proj", { host: "git.example.com", path: "group/sub/proj" }],
    ["https://gitlab.com/group/proj", { host: "gitlab.com", path: "group/proj" }],
  ])("parses %p", (value, expected) => {
    expect(parseForge(value, "github.com")).toEqual(expected);
  });
});

describe("refUrl", () => {
  const github = { host: "github.com", path: "o/r" };
  const gitlab = { host: "gitlab.example.com", path: "g/p" };

  it.each([
    ["", github, ref("github", "12"), "https://github.com/o/r/pull/12"],
    ["", gitlab, ref("gitlab", "3"), "https://gitlab.example.com/g/p/-/merge_requests/3"],
    ["", null, ref("clickup", "86abc"), "https://app.clickup.com/t/86abc"],
    ["linear = riotbyte", null, ref("linear", "RIOT-1"), "https://linear.app/riotbyte/issue/RIOT-1"],
    ["linear = riotbyte\nlinear_teams = riot, rmdg", null, ref("linear", "RMDG-2"), "https://linear.app/riotbyte/issue/RMDG-2"],
    ["linear = riotbyte\nlinear_teams = RIOT", null, ref("linear", "riot-741"), "https://linear.app/riotbyte/issue/RIOT-741"],
    ["linear = riotbyte\nlinear_teams = RIOT", null, ref("linear", "Riot-7"), "https://linear.app/riotbyte/issue/RIOT-7"],
    ["github = a/b", gitlab, ref("github", "1"), "https://github.com/a/b/pull/1"],
    ["gitlab = group/proj", null, ref("gitlab", "1"), "https://gitlab.com/group/proj/-/merge_requests/1"],
  ])("resolves case %#", (conf, remote, r, url) => {
    expect(refUrl(r, config(conf, remote))).toBe(url);
  });

  it.each([
    ["", null, ref("github", "12")],
    ["", gitlab, ref("github", "12")],
    ["github = off", github, ref("github", "12")],
    ["", github, ref("gitlab", "1")],
    ["", null, ref("linear", "RIOT-1")],
    ["linear = riotbyte\nlinear_teams = RIOT", null, ref("linear", "UTF-8")],
    ["linear = riotbyte\nlinear_teams = RIOT", null, ref("linear", "utf-8")],
    ["linear = riotbyte", null, ref("linear", "riot-741")],
    ["clickup = off", null, ref("clickup", "86abc")],
  ])("leaves case %# unresolved", (conf, remote, r) => {
    expect(refUrl(r, config(conf, remote))).toBeNull();
  });

  it.each([
    ["", true],
    ["commits = off", false],
    ["commits = no", false],
    ["commits = on", true],
  ])("with %p has commits %p", (conf, enabled) => {
    expect(config(conf).commits).toBe(enabled);
  });
});

describe("confCandidates", () => {
  it("walks to the root when outside git", () => {
    expect(confCandidates("/a/b", null)).toEqual(["/a/b", "/a", "/"]);
  });

  it("checks the repo, its main worktree, then the parents of the repo", () => {
    const git = { root: "/w/feat", common: "/p/main/.git" };
    expect(confCandidates("/w/feat/src", git)).toEqual(["/w/feat/src", "/w/feat", "/p/main", "/w", "/"]);
  });
});
