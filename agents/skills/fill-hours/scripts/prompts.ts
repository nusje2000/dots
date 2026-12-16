import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { err, isRecord, ok, type Result } from "./config.ts";
import { lines, repoOf, run } from "./git.ts";
import type { Event } from "./sources.ts";

export type PromptLog = { tool: string; path: string; folderKey: string; idKey: string; resume: string };
export type Prompt = { at: Date; folder: string; title: string; conversation: string | undefined };

export const PROMPT_LOGS: PromptLog[] = [
  {
    tool: "claude",
    path: join(homedir(), ".claude/history.jsonl"),
    folderKey: "project",
    idKey: "sessionId",
    resume: "claude --resume",
  },
  {
    tool: "antigravity",
    path: join(homedir(), ".gemini/antigravity-cli/history.jsonl"),
    folderKey: "workspace",
    idKey: "conversationId",
    resume: "agy --conversation",
  },
];

const BARE_COMMAND = /^\/\S+\s*$/;
const TITLE_LENGTH = 140;

const parseJson = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

export const parsePrompt = (log: PromptLog, line: string): Prompt | null => {
  const entry = parseJson(line);
  if (!isRecord(entry)) {
    return null;
  }
  const { display, timestamp, [log.folderKey]: folder, [log.idKey]: id } = entry;
  if (typeof display !== "string" || typeof timestamp !== "number" || typeof folder !== "string") {
    return null;
  }
  return BARE_COMMAND.test(display)
    ? null
    : {
        at: new Date(timestamp),
        folder,
        title: display.replace(/\s+/g, " ").trim().slice(0, TITLE_LENGTH),
        conversation: typeof id === "string" ? `cd '${folder}' && ${log.resume} ${id}` : undefined,
      };
};

const ancestors = (path: string): string[] => (dirname(path) === path ? [path] : [path, ...ancestors(dirname(path))]);

const repoOfFolder = async (folder: string, roots: string[]): Promise<string> => {
  const parents = ancestors(folder);
  const candidates = [...parents, ...parents.flatMap((path) => roots.map((root) => join(root, basename(path))))];
  const gitDirs = await Promise.all(
    candidates.map((path) => run(["git", "-C", path, "rev-parse", "--path-format=absolute", "--git-common-dir"], 10)),
  );
  const found = gitDirs.find((gitDir) => gitDir.ok);
  return found?.ok ? repoOf(found.value.trim()) : `local/${basename(folder)}`.toLowerCase();
};

export const readPrompts = async (log: PromptLog, roots: string[], since: string): Promise<Result<Event[]>> => {
  const file = Bun.file(log.path);
  if (!(await file.exists())) {
    return err(`no prompt history at ${log.path}`);
  }
  const prompts = lines(await file.text())
    .map((line) => parsePrompt(log, line))
    .filter((prompt) => prompt !== null)
    .filter(({ at }) => at >= new Date(`${since}T00:00:00`));
  const folders = [...new Set(prompts.map(({ folder }) => folder))];
  const repos = new Map(
    await Promise.all(folders.map(async (folder): Promise<[string, string]> => [folder, await repoOfFolder(folder, roots)])),
  );
  return ok(
    prompts.map(({ at, folder, title, conversation }) => ({
      at,
      repo: repos.get(folder) ?? folder,
      kind: `${log.tool} prompt`,
      title,
      conversation,
    })),
  );
};
