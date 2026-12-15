import { dirname } from "node:path";

export type Tracker = "github" | "gitlab" | "linear" | "clickup";

export type Ref = { kind: "ref"; tracker: Tracker; id: string };

export type Forge = { host: string; path: string };

export type Linear = { workspace: string; teams: Set<string> | null };

export type LinkConfig = {
  github: Forge | null;
  gitlab: Forge | null;
  linear: Linear | null;
  clickup: boolean;
  commits: boolean;
};

export type GitDirs = { root: string; common: string };

const OFF = new Set(["off", "false", "no", "0", ""]);

const isOff = (value: string) => OFF.has(value.toLowerCase());

const unquote = (value: string) => (/^".*"$/.test(value) ? value.slice(1, -1) : value);

export const parseConf = (text: string): Map<string, string> =>
  new Map(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"))
      .flatMap((line): [string, string][] => {
        const eq = line.indexOf("=");
        return eq === -1 ? [] : [[line.slice(0, eq).trim(), unquote(line.slice(eq + 1).trim())]];
      }),
  );

const walkUp = (dir: string, stop: string): string[] =>
  dir === stop || dir === "/" ? [dir] : [dir, ...walkUp(dirname(dir), stop)];

export const confCandidates = (cwd: string, git: GitDirs | null): string[] => {
  if (git === null) {
    return walkUp(cwd, "/");
  }
  const above = git.root === "/" ? [] : walkUp(dirname(git.root), "/");
  return [...new Set([...walkUp(cwd, git.root), dirname(git.common), ...above])];
};

const stripRepoPath = (path: string) => path.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\.git$/, "");

const forge = (host: string, path: string): Forge | null => {
  const clean = stripRepoPath(path);
  return host !== "" && clean.split("/").length >= 2 ? { host, path: clean } : null;
};

export const parseForge = (value: string, defaultHost: string): Forge | null => {
  const [first, ...rest] = value.replace(/^https?:\/\//, "").split("/");
  return first.includes(".") ? forge(first, rest.join("/")) : forge(defaultHost, value);
};

const SCP_REMOTE = /^[\w.-]+@([^:/]+):(.+)$/;

const parseUrlRemote = (remote: string): Forge | null => {
  try {
    const url = new URL(remote);
    return forge(url.hostname, url.pathname);
  } catch {
    return null;
  }
};

export const parseRemote = (remote: string): Forge | null => {
  const scp = remote.trim().match(SCP_REMOTE);
  return scp ? forge(scp[1], scp[2]) : parseUrlRemote(remote.trim());
};

const forgeSetting = (value: string | undefined, defaultHost: string, fallback: Forge | null) => {
  if (value === undefined) {
    return fallback;
  }
  return isOff(value) ? null : parseForge(value, defaultHost);
};

const flag = (value: string | undefined, fallback: boolean) => (value === undefined ? fallback : !isOff(value));

const teams = (value: string | undefined) => {
  const keys = (value ?? "").split(/[\s,]+/).filter(Boolean).map((key) => key.toUpperCase());
  return keys.length === 0 ? null : new Set(keys);
};

const linear = (conf: Map<string, string>): Linear | null => {
  const workspace = conf.get("linear");
  return workspace === undefined || isOff(workspace) ? null : { workspace, teams: teams(conf.get("linear_teams")) };
};

const remoteOn = (remote: Forge | null, test: (host: string) => boolean) => (remote && test(remote.host) ? remote : null);

export const buildConfig = (conf: Map<string, string>, remote: Forge | null): LinkConfig => ({
  github: forgeSetting(conf.get("github"), "github.com", remoteOn(remote, (host) => host === "github.com")),
  gitlab: forgeSetting(conf.get("gitlab"), "gitlab.com", remoteOn(remote, (host) => host.includes("gitlab"))),
  linear: linear(conf),
  clickup: flag(conf.get("clickup"), true),
  commits: flag(conf.get("commits"), true),
});

const forgeUrl = (forge: Forge) => `https://${forge.host}/${forge.path}`;

const isUpper = (id: string) => id === id.toUpperCase();

const linearAllows = (config: Linear, id: string) =>
  config.teams === null ? isUpper(id) : config.teams.has(id.split("-")[0].toUpperCase());

const refUrls: Record<Tracker, (id: string, config: LinkConfig) => string | null> = {
  github: (id, { github }) => github && `${forgeUrl(github)}/pull/${id}`,
  gitlab: (id, { gitlab }) => gitlab && `${forgeUrl(gitlab)}/-/merge_requests/${id}`,
  linear: (id, config) =>
    config.linear && linearAllows(config.linear, id) ? `https://linear.app/${config.linear.workspace}/issue/${id.toUpperCase()}` : null,
  clickup: (id, { clickup }) => (clickup ? `https://app.clickup.com/t/${id}` : null),
};

export const refUrl = (ref: Ref, config: LinkConfig) => refUrls[ref.tracker](ref.id, config);
