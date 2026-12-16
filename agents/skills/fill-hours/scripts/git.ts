import { basename, dirname } from "node:path";
import { err, ok, type Result } from "./config.ts";

export const run = async (command: string[], timeoutSeconds = 60): Promise<Result<string>> => {
  try {
    const child = Bun.spawn(command, { stdout: "pipe", stderr: "pipe", timeout: timeoutSeconds * 1000 });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return code === 0 ? ok(stdout) : err(`${command.slice(0, 3).join(" ")}: ${stderr.trim().slice(0, 300) || `exit ${code}`}`);
  } catch (error) {
    return err(`${command[0]}: ${error instanceof Error ? error.message : "could not start"}`);
  }
};

export const lines = (text: string) => text.split("\n").filter(Boolean);

export const repoKey = (remote: string): string | null => {
  const found = remote.trim().match(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^:/]+)(?::\d+(?=\/))?[:/](.+?)(?:\.git)?\/?$/i);
  return found ? `${found[1]}/${found[2]}`.toLowerCase() : null;
};

export const repoOf = async (gitDir: string): Promise<string> => {
  const remote = await run(["git", "--git-dir", gitDir, "remote", "get-url", "origin"], 10);
  const folder = basename(gitDir).startsWith(".") ? basename(dirname(gitDir)) : basename(gitDir);
  return (remote.ok ? repoKey(remote.value) : null) ?? `local/${folder}`.toLowerCase();
};
