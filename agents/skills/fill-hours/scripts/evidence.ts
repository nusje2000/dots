#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { bucketOf, CONFIG_PATH, loadConfig } from "./config.ts";
import { type Activity, clock, formatMinutes, longGaps, minutesPerBucket, toSessions, workday } from "./sessions.ts";
import { collectEvents, type Event } from "./sources.ts";

const USAGE = `Usage: evidence.ts --since YYYY-MM-DD [--until YYYY-MM-DD] [--events]

Prints git activity and agent prompts per workday with a low and high time estimate per repository.
  --events  also list every event and the command that reopens each conversation
Config: ${CONFIG_PATH}`;

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const isDate = (value: string | undefined): value is string =>
  /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") && !Number.isNaN(Date.parse(value ?? ""));

const { values } = parseArgs({
  options: {
    since: { type: "string" },
    until: { type: "string" },
    events: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

const since = isDate(values.since) ? values.since : fail(USAGE);
const requestedUntil = values.until ?? workday(new Date());
const until = isDate(requestedUntil) ? requestedUntil : fail(USAGE);
const loaded = await loadConfig();
const config = loaded.ok ? loaded.value : fail(loaded.error);
const reports = await collectEvents(config, { since, until });

const unique = (events: Event[]) => [
  ...new Map(events.map((event) => [[event.repo, event.at.getTime(), event.kind, event.title].join("|"), event])).values(),
];

const activities: Activity[] = unique(reports.flatMap(({ result }) => (result.ok ? result.value : [])))
  .filter(({ at }) => workday(at) >= since && workday(at) <= until)
  .map(({ at, repo, kind, title, conversation }) => ({
    at,
    bucket: bucketOf(config, repo, title),
    kind,
    title,
    conversation,
  }))
  .toSorted((a, b) => a.at.getTime() - b.at.getTime());

const conversations = (events: Activity[]) =>
  [...Map.groupBy(events.filter(({ conversation }) => conversation), ({ conversation }) => conversation)].map(
    ([conversation, [first, ...rest]]) =>
      `  ${conversation} (${first ? `${clock(first.at)}, ${first.bucket}` : ""}, ${rest.length + 1} prompts)`,
  );

const dayReport = ([day, events]: [string, Activity[]]) => {
  const high = toSessions(events, { eveningFrom: config.eveningFrom });
  const low = minutesPerBucket(toSessions(events, { eveningFrom: null }));
  const gaps = longGaps(high);
  const weekday = new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" });
  return [
    `## ${weekday} ${day}`,
    `sessions: ${high.map((session) => `${clock(session[0].at)}-${clock((session.at(-1) ?? session[0]).at)}`).join(", ")}`,
    ...(gaps.length > 0 ? [`evening gaps over 90m counted in high: ${gaps.join(", ")}`] : []),
    ...[...minutesPerBucket(high)].map(([bucket, minutes]) => {
      const count = events.filter((event) => event.bucket === bucket).length;
      return `- ${bucket}: low ${formatMinutes(low.get(bucket) ?? 0)}, high ${formatMinutes(minutes)}, ${count} events`;
    }),
    ...(values.events ? events.map((event) => `  ${clock(event.at)} ${event.kind} [${event.bucket}] ${event.title}`) : []),
    ...(values.events ? ["conversations:", ...conversations(events)] : []),
  ].join("\n");
};

const sourceLines = reports.map(({ source, result }) =>
  result.ok ? `- ${source}: ok` : `- ${source}: FAILED, its activity is missing below (${result.error})`,
);

console.log(
  [
    `# Evidence ${since} to ${until}`,
    sourceLines.join("\n"),
    ...[...Map.groupBy(activities, ({ at }) => workday(at))].map(dayReport),
  ].join("\n\n"),
);
