import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "../shared/proc.ts";
import { indexFiles, parseLsFiles, type RepoFiles } from "./repofiles.ts";
import { buildConfig, confCandidates, type LinkConfig, parseConf, parseRemote } from "./config.ts";

export type Repo = { root: string; gitDir: string; common: string };

const git = (cwd: string, ...args: string[]) => run(["git", "-C", cwd, ...args], { timeoutMs: 2000 });

export const repoAt = async (cwd: string): Promise<Repo | null> => {
  const { stdout, ok } = await git(cwd, "rev-parse", "--path-format=absolute", "--show-toplevel", "--absolute-git-dir", "--git-common-dir");
  const [root, gitDir, common] = stdout.trim().split("\n");
  return ok && root && gitDir && common ? { root, gitDir, common } : null;
};

const readConf = (cwd: string, repo: Repo | null) => {
  const file = confCandidates(cwd, repo)
    .map((dir) => join(dir, ".nut.conf"))
    .find((path) => existsSync(path));
  return parseConf(file ? readFileSync(file, "utf8") : "");
};

const originRemote = async (cwd: string) => {
  const { stdout, ok } = await git(cwd, "remote", "get-url", "origin");
  return ok ? parseRemote(stdout) : null;
};

export const loadConfig = async (cwd: string, repo: Repo | null): Promise<LinkConfig> =>
  buildConfig(readConf(cwd, repo), repo ? await originRemote(cwd) : null);

export const repoFiles = async (repo: Repo): Promise<RepoFiles | null> => {
  const { stdout, ok } = await git(repo.root, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
  return ok ? indexFiles(repo.root, parseLsFiles(stdout)) : null;
};

export const parseBatchCheck = (shas: string[], output: string): Map<string, string> =>
  new Map(
    output
      .split("\n")
      .slice(0, shas.length)
      .flatMap((line, i): [string, string][] => {
        const [full, type] = line.split(" ");
        return type === "commit" ? [[shas[i], full]] : [];
      }),
  );

export const verifyCommits = async (repo: Repo, shas: string[]): Promise<Map<string, string>> => {
  if (shas.length === 0) {
    return new Map();
  }
  const input = shas.map((sha) => `${sha}^{commit}\n`).join("");
  const { stdout } = await run(["git", "-C", repo.root, "cat-file", "--batch-check"], { stdin: input, timeoutMs: 3000 });
  return parseBatchCheck(shas, stdout);
};
