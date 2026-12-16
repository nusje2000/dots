import { dirname } from "node:path";
import { type Config, err, ok, type Result } from "./config.ts";
import { lines, repoOf, run } from "./git.ts";
import { PROMPT_LOGS, readPrompts } from "./prompts.ts";

export type Event = { at: Date; repo: string; kind: string; title: string; conversation?: string };
export type Range = { since: string; until: string };
export type SourceReport = { source: string; result: Result<Event[]> };

const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const toEvent = (line: string): Event[] => {
  const [repo, at, kind, ...title] = line.split("\t");
  const date = new Date(at ?? "");
  return repo && kind && !Number.isNaN(date.getTime()) ? [{ at: date, repo, kind, title: title.join(" ") }] : [];
};

const commitsIn = async (gitDir: string, authors: string[], since: string): Promise<Result<Event[]>> => {
  const repo = await repoOf(gitDir);
  const log = await run([
    "git", "--git-dir", gitDir, "log", "--all", "--reflog", "--no-merges", `--since=${since}T00:00:00`,
    "--format=%aI%x09%ae%x09%s",
  ]);
  return log.ok
    ? ok(
        lines(log.value).flatMap((line) => {
          const [at, email = "", ...subject] = line.split("\t");
          const title = subject.join(" ");
          return authors.some((author) => email.toLowerCase().includes(author)) && !/^chore.*\brelease\b/i.test(title)
            ? toEvent([repo, at, "commit", title].join("\t"))
            : [];
        }),
      )
    : log;
};

const localGit = async (config: Config, { since }: Range): Promise<Result<Event[]>> => {
  const email = await run(["git", "config", "--global", "user.email"], 10);
  const authors = config.authors.length > 0 ? config.authors : lines(email.ok ? email.value.toLowerCase() : "");
  if (authors.length === 0) {
    return err("no author email: set authors in the config");
  }
  const found = await run(["find", ...config.roots, "-maxdepth", "4", "-name", "node_modules", "-prune", "-o", "-name", ".git", "-print"]);
  if (!found.ok) {
    return found;
  }
  const gitDirs = await Promise.all(
    lines(found.value).map((path) =>
      run(["git", "-C", dirname(path), "rev-parse", "--path-format=absolute", "--git-common-dir"], 10),
    ),
  );
  const unique = [...new Set(gitDirs.flatMap((dir) => (dir.ok ? [dir.value.trim()] : [])))];
  const results = await Promise.all(unique.map((dir) => commitsIn(dir, authors, since)));
  const failed = results.flatMap((result) => (result.ok ? [] : [result.error]));
  return failed.length > 0 ? err(failed.join("; ")) : ok(results.flatMap((result) => (result.ok ? result.value : [])));
};

const PULL_REQUESTS = `query($q:String!,$endCursor:String){search(query:$q,type:ISSUE,first:40,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number title createdAt mergedAt author{login} mergedBy{login} repository{nameWithOwner} reviews(first:60){nodes{author{login} submittedAt}} comments(first:60){nodes{author{login} createdAt}} reviewThreads(first:60){nodes{comments(first:15){nodes{author{login} createdAt}}}}}}}}`;

const pullRequestFilter = (login: string) => `
.data.search.nodes[] | ("github.com/" + (.repository.nameWithOwner | ascii_downcase)) as $r | "#\\(.number) \\(.title)" as $t |
(select(.author.login == "${login}") | [$r, .createdAt, "pr-open", $t]),
(select(.mergedBy.login == "${login}" and .mergedAt != null) | [$r, .mergedAt, "merge", $t]),
(.reviews.nodes[] | select(.author.login == "${login}" and .submittedAt != null) | [$r, .submittedAt, "review", $t]),
(.comments.nodes[] | select(.author.login == "${login}") | [$r, .createdAt, "comment", $t]),
(.reviewThreads.nodes[].comments.nodes[] | select(.author.login == "${login}") | [$r, .createdAt, "review-comment", $t]) | @tsv`;

const EVENTS_FILTER = `.[] | select(.type | IN("DeleteEvent", "MemberEvent", "WatchEvent", "ForkEvent") | not) | [("github.com/" + (.repo.name | ascii_downcase)), .created_at, (.type | rtrimstr("Event") | ascii_downcase), (.payload.ref // "")] | @tsv`;

const github = async (_: Config, { since }: Range): Promise<Result<Event[]>> => {
  const user = await run(["gh", "api", "user", "--jq", ".login"], 20);
  if (!user.ok) {
    return user;
  }
  const login = user.value.trim();
  const search = (qualifier: string) =>
    run([
      "gh", "api", "graphql", "--paginate", "-f", `query=${PULL_REQUESTS}`,
      "-f", `q=is:pr ${qualifier}:${login} updated:>=${since}`, "--jq", pullRequestFilter(login),
    ], 300);
  const results = await Promise.all([
    search("involves"),
    search("reviewed-by"),
    run(["gh", "api", "--paginate", `users/${login}/events?per_page=100`, "--jq", EVENTS_FILTER], 120),
  ]);
  const failed = results.flatMap((result) => (result.ok ? [] : [result.error]));
  return failed.length > 0
    ? err(failed.join("; "))
    : ok(results.flatMap((result) => (result.ok ? lines(result.value).flatMap(toEvent) : [])));
};

const gitlabJson = async (host: string, path: string): Promise<Result<any>> => {
  const response = await run(["glab", "api", "--hostname", host, path]);
  if (!response.ok) {
    return response;
  }
  try {
    return ok(JSON.parse(response.value));
  } catch {
    return err(`${host}/${path}: invalid JSON`);
  }
};

const gitlabEvents = async (host: string, path: string, page = 1): Promise<Result<any[]>> => {
  const current = await gitlabJson(host, `${path}&per_page=100&page=${page}`);
  if (!current.ok || current.value.length === 0) {
    return current;
  }
  const rest = await gitlabEvents(host, path, page + 1);
  return rest.ok ? ok([...current.value, ...rest.value]) : rest;
};

const gitlab = (host: string) => async (_: Config, { since, until }: Range): Promise<Result<Event[]>> => {
  const user = await gitlabJson(host, "user");
  if (!user.ok) {
    return user;
  }
  const events = await gitlabEvents(
    host,
    `users/${user.value.id}/events?after=${shiftDate(since, -1)}&before=${shiftDate(until, 2)}`,
  );
  if (!events.ok) {
    return events;
  }
  const ids = [...new Set(events.value.map((event) => event.project_id))];
  const projects = new Map(
    await Promise.all(
      ids.map(async (id) => {
        const project = await gitlabJson(host, `projects/${id}`);
        return [id, project.ok ? project.value.path_with_namespace : `project-${id}`] as const;
      }),
    ),
  );
  return ok(
    events.value.map((event) => ({
      at: new Date(event.created_at),
      repo: `${host}/${projects.get(event.project_id)}`.toLowerCase(),
      kind: event.action_name,
      title: [event.push_data?.ref, event.target_title ?? event.push_data?.commit_title].filter(Boolean).join(": "),
    })),
  );
};

export const collectEvents = (config: Config, range: Range): Promise<SourceReport[]> =>
  Promise.all(
    [
      { source: "local git", fetch: localGit },
      { source: "github", fetch: github },
      ...PROMPT_LOGS.map((log) => ({
        source: `${log.tool} prompts`,
        fetch: ({ roots }: Config, range: Range) => readPrompts(log, roots, range.since),
      })),
      ...config.gitlabHosts.map((host) => ({ source: `gitlab ${host}`, fetch: gitlab(host) })),
    ].map(async ({ source, fetch }) => ({ source, result: await fetch(config, range) })),
  );
