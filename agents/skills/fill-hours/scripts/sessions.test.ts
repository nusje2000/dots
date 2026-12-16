import { describe, expect, test } from "bun:test";
import { bucketOf, parseConfig } from "./config.ts";
import { type Activity, formatMinutes, longGaps, minutesPerBucket, toSessions, workday } from "./sessions.ts";
import { repoKey } from "./git.ts";
import { parsePrompt, PROMPT_LOGS } from "./prompts.ts";

const at = (time: string, bucket = "a"): Activity => ({
  at: new Date(`2026-03-${time}:00`),
  bucket,
  kind: "commit",
  title: "",
});

describe("toSessions", () => {
  test.each([
    ["joins activity up to 45 minutes apart", ["02T10:00", "02T10:45"], 18, 1],
    ["splits daytime activity further apart", ["02T10:00", "02T10:46"], 18, 2],
    ["joins everything in the evening", ["02T18:00", "02T21:00", "03T01:00"], 18, 1],
    ["splits the evening when the rule is off", ["02T18:00", "02T21:00"], null, 2],
    ["does not join the evening to the next workday", ["02T23:00", "03T09:00"], 18, 2],
    ["splits at the day boundary", ["03T04:50", "03T05:10"], 18, 2],
  ])("%s", (_, times, eveningFrom, expected) => {
    expect(toSessions(times.map((time) => at(time)), { eveningFrom })).toHaveLength(expected);
  });
});

test("minutesPerBucket adds a lead-in and gives each gap to the activity that ends it", () => {
  const sessions = toSessions([at("02T10:00", "a"), at("02T10:30", "b"), at("02T10:40", "a")], { eveningFrom: 18 });
  expect([...minutesPerBucket(sessions)]).toEqual([["a", 25], ["b", 30]]);
});

test("longGaps reports evening gaps over 90 minutes", () => {
  expect(longGaps(toSessions([at("02T18:00"), at("02T19:30"), at("02T21:30")], { eveningFrom: 18 }))).toEqual(["19:30-21:30"]);
});

test.each([["03T04:59", "2026-03-02"], ["03T05:00", "2026-03-03"], ["01T02:00", "2026-02-28"]])("workday of %s is %s", (time, expected) => {
  expect(workday(at(time).at)).toBe(expected);
});

test.each([[14, "0m"], [29, "15m"], [60, "1h"], [134, "2h"], [135, "2h15m"]])("formatMinutes rounds %d down to %s", (minutes, expected) => {
  expect(formatMinutes(minutes)).toBe(expected);
});

test.each([
  ["git@github.com:Owner/Repo.git", "github.com/owner/repo"],
  ["https://github.com/owner/repo", "github.com/owner/repo"],
  ["ssh://git@git.example.com:2222/group/sub/repo.git", "git.example.com/group/sub/repo"],
])("repoKey(%s)", (remote, expected) => {
  expect(repoKey(remote)).toBe(expected);
});

test("overrides win over the repository mapping", () => {
  const config = parseConfig({
    repos: { "github.com/o/infra": { kind: "direct", row: "Platform" } },
    overrides: [{ repo: "github.com/o/infra", pattern: "\\bshop\\b", target: { kind: "ticketed", row: "Shop" } }],
  });
  const buckets = config.ok ? ["fix shop", "fix dns"].map((title) => bucketOf(config.value, "github.com/o/infra", title)) : [];
  expect(buckets).toEqual(["github.com/o/infra -> Shop (ticketed)", "github.com/o/infra -> Platform (direct)"]);
});

test("a malformed target is an error", () => {
  expect(parseConfig({ repos: { x: { kind: "direct" } } }).ok).toBe(false);
});

const [claude, antigravity] = PROMPT_LOGS;

test.each([
  ["claude", claude, { display: "fix\nit", timestamp: 1000, project: "/p/app", sessionId: "s1" }, "cd '/p/app' && claude --resume s1"],
  ["antigravity", antigravity, { display: "fix\nit", timestamp: 1000, workspace: "/p/app", conversationId: "c1" }, "cd '/p/app' && agy --conversation c1"],
  ["antigravity without an id", antigravity, { display: "fix it", timestamp: 1000, workspace: "/p/app" }, undefined],
])("parsePrompt reads %s", (_, log, entry, conversation) => {
  expect(log && parsePrompt(log, JSON.stringify(entry))).toEqual({ at: new Date(1000), folder: "/p/app", title: "fix it", conversation });
});

test.each([
  ["a bare command", JSON.stringify({ display: "/clear", timestamp: 1000, project: "/p" })],
  ["a line without a folder", JSON.stringify({ display: "hi", timestamp: 1000 })],
  ["a broken line", "{"],
])("parsePrompt skips %s", (_, line) => {
  expect(claude && parsePrompt(claude, line)).toBeNull();
});
