import { match } from "../shared/match.ts";
import { type Candidate, type Choice, fileLabel, type NvimTarget, type OpenTarget, type Target } from "./matches.ts";

export type Act = { verb: "open" | "copy"; keep: boolean };

export type Mode =
  | { kind: "browse" }
  | { kind: "filter" }
  | { kind: "choose"; options: Choice[]; current: number; act: Act }
  | { kind: "noNvim"; target: NvimTarget; keep: boolean };

export type State = { items: Candidate[]; current: number; query: string; mode: Mode };

export type Effect =
  | { kind: "none" }
  | { kind: "quit" }
  | { kind: "open"; target: OpenTarget; keep: boolean }
  | { kind: "copy"; text: string; keep: boolean }
  | { kind: "splitWindow"; target: NvimTarget; keep: boolean }
  | { kind: "splitPane"; target: NvimTarget; keep: boolean };

type Step = { state: State; effect: Effect };

const NAMED: Record<string, string> = {
  "\x1b[A": "up",
  "\x1b[B": "down",
  "\x1bOA": "up",
  "\x1bOB": "down",
  "\x1b": "esc",
  "\x1b\r": "shift-enter",
  "\x1b[13;2u": "shift-enter",
  "\x1b[27;2;13~": "shift-enter",
  "\r": "enter",
  "\n": "enter",
  "\x7f": "backspace",
  "\b": "backspace",
  "\x03": "ctrl-c",
  "\x0e": "down",
  "\x10": "up",
};

const KEY_TOKEN = /\x1b\[[0-9;]*[A-Za-z~]|\x1bO[A-Za-z]|\x1b\r|\x1b|[\s\S]/gu;

export const decodeKeys = (chunk: string): string[] => Array.from(chunk.matchAll(KEY_TOKEN), ([token]) => NAMED[token] ?? token);

const labels: { [K in Target["kind"]]: (target: Extract<Target, { kind: K }>) => string } = {
  url: ({ url }) => url,
  email: ({ address }) => address,
  file: ({ path }) => path,
  preview: ({ path }) => path,
  commit: ({ sha }) => sha,
  choice: ({ options }) => options.map(({ label }) => label).join("\n"),
};

export const targetLabel = (item: Candidate) => match(item.target, labels);

const isVisible = (query: string) => (item: Candidate) =>
  query === "" || `${item.text}\n${targetLabel(item)}`.toLowerCase().includes(query.toLowerCase());

export const visibleIndices = (state: Pick<State, "items" | "query">) =>
  state.items.flatMap((item, index) => (isVisible(state.query)(item) ? [index] : []));

const snap = (state: State): State => {
  const visible = visibleIndices(state);
  return visible.includes(state.current) ? state : { ...state, current: visible[visible.length - 1] ?? -1 };
};

export const initialState = (items: Candidate[]): State => ({
  items,
  current: items.length - 1,
  query: "",
  mode: { kind: "browse" },
});

const move = (state: State, delta: number): State => {
  const visible = visibleIndices(state);
  if (visible.length === 0) {
    return state;
  }
  const position = visible.indexOf(state.current);
  return { ...state, current: visible[(position + delta + visible.length) % visible.length] };
};

const jump = (state: State, edge: "first" | "last"): State => {
  const visible = visibleIndices(state);
  return { ...state, current: (edge === "first" ? visible[0] : visible[visible.length - 1]) ?? -1 };
};

const stay = (state: State): Step => ({ state, effect: { kind: "none" } });

const quit = (state: State): Step => ({ state, effect: { kind: "quit" } });

const copyTexts: { [K in OpenTarget["kind"]]: (target: Extract<OpenTarget, { kind: K }>) => string } = {
  url: ({ url }) => url,
  email: ({ address }) => address,
  file: fileLabel,
  preview: ({ path }) => path,
  commit: ({ sha }) => sha,
};

export const copyText = (target: OpenTarget): string => match(target, copyTexts);

const browse = (state: State): State => ({ ...state, mode: { kind: "browse" } });

const perform = (state: State, target: OpenTarget, act: Act): Step => {
  const next = act.keep ? browse(state) : state;
  return act.verb === "copy"
    ? { state: next, effect: { kind: "copy", text: copyText(target), keep: act.keep } }
    : { state: next, effect: { kind: "open", target, keep: act.keep } };
};

const act = (verb: Act["verb"], keep: boolean) => (state: State): Step => {
  const target = state.items[state.current]?.target;
  if (!target) {
    return stay(state);
  }
  return target.kind === "choice"
    ? stay({ ...state, mode: { kind: "choose", options: target.options, current: 0, act: { verb, keep } } })
    : perform(state, target, { verb, keep });
};

const browseKeys: Record<string, (state: State) => Step> = {
  j: (s) => stay(move(s, 1)),
  down: (s) => stay(move(s, 1)),
  n: (s) => stay(move(s, 1)),
  k: (s) => stay(move(s, -1)),
  up: (s) => stay(move(s, -1)),
  N: (s) => stay(move(s, -1)),
  g: (s) => stay(jump(s, "first")),
  G: (s) => stay(jump(s, "last")),
  enter: act("open", false),
  "shift-enter": act("open", true),
  y: act("copy", false),
  Y: act("copy", true),
  "/": (s) => stay({ ...s, mode: { kind: "filter" } }),
  q: quit,
  esc: quit,
  "ctrl-c": quit,
};

const filterKeys: Record<string, (state: State) => Step> = {
  down: (s) => stay(move(s, 1)),
  up: (s) => stay(move(s, -1)),
  enter: (s) => stay({ ...s, mode: { kind: "browse" } }),
  esc: (s) => stay(snap({ ...s, query: "", mode: { kind: "browse" } })),
  backspace: (s) => stay(snap({ ...s, query: s.query.slice(0, -1) })),
  "ctrl-c": quit,
};

const reduceBrowse = (state: State, key: string): Step => browseKeys[key]?.(state) ?? stay(state);

const reduceFilter = (state: State, key: string): Step => {
  const handler = filterKeys[key];
  if (handler) {
    return handler(state);
  }
  return key.length === 1 && key >= " " ? stay(snap({ ...state, query: state.query + key })) : stay(state);
};

type ChooseMode = Extract<Mode, { kind: "choose" }>;

const pick = (state: State, choice: Choice | undefined, chosen: Act): Step =>
  choice ? perform(state, choice.target, chosen) : stay(state);

const reduceChoose = (state: State, mode: ChooseMode, key: string): Step => {
  const { options, current } = mode;
  const cycle = (delta: number) =>
    stay({ ...state, mode: { ...mode, current: (current + delta + options.length) % options.length } });
  const actions: Record<string, () => Step> = {
    j: () => cycle(1),
    down: () => cycle(1),
    k: () => cycle(-1),
    up: () => cycle(-1),
    enter: () => pick(state, options[current], mode.act),
    esc: () => stay(browse(state)),
    q: () => stay(browse(state)),
    "ctrl-c": () => quit(state),
  };
  const digit = /^[1-9]$/.test(key) ? () => pick(state, options[Number(key) - 1], mode.act) : undefined;
  return (actions[key] ?? digit)?.() ?? stay(state);
};

const split = (state: State, kind: "splitWindow" | "splitPane", target: NvimTarget, keep: boolean): Step => ({
  state: keep ? browse(state) : state,
  effect: { kind, target, keep },
});

const reduceNoNvim = (state: State, target: NvimTarget, keep: boolean, key: string): Step => {
  const actions: Record<string, () => Step> = {
    w: () => split(state, "splitWindow", target, keep),
    s: () => split(state, "splitPane", target, keep),
    esc: () => stay(browse(state)),
    q: () => stay(browse(state)),
    "ctrl-c": () => quit(state),
  };
  return actions[key]?.() ?? stay(state);
};

export const reduce = (state: State, key: string): Step => {
  const mode = state.mode;
  if (mode.kind === "noNvim") {
    return reduceNoNvim(state, mode.target, mode.keep, key);
  }
  if (mode.kind === "choose") {
    return reduceChoose(state, mode, key);
  }
  return mode.kind === "filter" ? reduceFilter(state, key) : reduceBrowse(state, key);
};
