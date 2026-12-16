import { homedir } from "node:os";
import { join } from "node:path";

export type Target = { kind: "direct"; row: string } | { kind: "ticketed"; row: string } | { kind: "ignored" };
export type Override = { repo: string; pattern: RegExp; target: Target };
export type Config = {
  authors: string[];
  roots: string[];
  gitlabHosts: string[];
  eveningFrom: number | null;
  repos: Map<string, Target>;
  overrides: Override[];
};
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const CONFIG_PATH = join(homedir(), ".config/fill-hours/config.json");

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const err = (error: string): Result<never> => ({ ok: false, error });

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

const parseEvening = (value: unknown): number | null => {
  if (value === null) {
    return null;
  }
  return typeof value === "number" ? value : 18;
};

const parseTarget = (value: unknown, where: string): Result<Target> => {
  if (!isRecord(value)) {
    return err(`${where}: expected an object`);
  }
  if (value.kind === "ignored") {
    return ok({ kind: "ignored" });
  }
  if ((value.kind === "direct" || value.kind === "ticketed") && typeof value.row === "string") {
    return ok({ kind: value.kind, row: value.row });
  }
  return err(`${where}: expected kind "direct" or "ticketed" with a row, or kind "ignored"`);
};

const parsePattern = (pattern: string, where: string): Result<RegExp> => {
  try {
    return ok(new RegExp(pattern, "i"));
  } catch {
    return err(`${where}: invalid pattern ${pattern}`);
  }
};

const parseOverride = (value: unknown, index: number): Result<Override> => {
  const where = `overrides[${index}]`;
  if (!isRecord(value) || typeof value.repo !== "string" || typeof value.pattern !== "string") {
    return err(`${where}: expected repo, pattern and target`);
  }
  const target = parseTarget(value.target, where);
  const pattern = parsePattern(value.pattern, where);
  if (!target.ok) {
    return target;
  }
  return pattern.ok ? ok({ repo: value.repo.toLowerCase(), pattern: pattern.value, target: target.value }) : pattern;
};

const collect = <T>(results: Result<T>[]): Result<T[]> => {
  const errors = results.flatMap((result) => (result.ok ? [] : [result.error]));
  return errors.length > 0 ? err(errors.join("\n")) : ok(results.flatMap((result) => (result.ok ? [result.value] : [])));
};

export const parseConfig = (raw: unknown): Result<Config> => {
  if (!isRecord(raw)) {
    return err("config: expected an object");
  }
  const repos = collect(
    Object.entries(isRecord(raw.repos) ? raw.repos : {}).map(([repo, value]): Result<[string, Target]> => {
      const target = parseTarget(value, `repos.${repo}`);
      return target.ok ? ok([repo.toLowerCase(), target.value]) : target;
    }),
  );
  const overrides = collect((Array.isArray(raw.overrides) ? raw.overrides : []).map(parseOverride));
  if (!repos.ok) {
    return repos;
  }
  if (!overrides.ok) {
    return overrides;
  }
  const roots = strings(raw.roots);
  return ok({
    authors: strings(raw.authors).map((author) => author.toLowerCase()),
    roots: (roots.length > 0 ? roots : ["~/projects"]).map((root) => root.replace(/^~(?=\/|$)/, homedir())),
    gitlabHosts: strings(raw.gitlabHosts),
    eveningFrom: parseEvening(raw.eveningFrom),
    repos: new Map(repos.value),
    overrides: overrides.value,
  });
};

export const loadConfig = async (): Promise<Result<Config>> => {
  const file = Bun.file(CONFIG_PATH);
  if (!(await file.exists())) {
    return parseConfig({});
  }
  try {
    return parseConfig(await file.json());
  } catch {
    return err(`${CONFIG_PATH}: invalid JSON`);
  }
};

export const bucketOf = (config: Config, repo: string, title: string): string => {
  const override = config.overrides.find((rule) => rule.repo === repo && rule.pattern.test(title));
  const target = override?.target ?? config.repos.get(repo);
  if (!target) {
    return `${repo} -> UNMAPPED`;
  }
  return target.kind === "ignored" ? `${repo} -> ignored` : `${repo} -> ${target.row} (${target.kind})`;
};
