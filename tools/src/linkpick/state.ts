import { match } from "../shared/match.ts";
import type { Candidate, NvimTarget, Target } from "./matches.ts";

export type Mode = { kind: "browse" } | { kind: "filter" } | { kind: "noNvim"; target: NvimTarget };

export type State = { items: Candidate[]; current: number; query: string; mode: Mode };

export type Effect =
  | { kind: "none" }
  | { kind: "quit" }
  | { kind: "open"; item: Candidate }
  | { kind: "splitWindow"; target: NvimTarget }
  | { kind: "splitPane"; target: NvimTarget };

type Step = { state: State; effect: Effect };

const NAMED: Record<string, string> = {
  "\x1b[A": "up",
  "\x1b[B": "down",
  "\x1bOA": "up",
  "\x1bOB": "down",
  "\x1b": "esc",
  "\r": "enter",
  "\n": "enter",
  "\x7f": "backspace",
  "\b": "backspace",
  "\x03": "ctrl-c",
  "\x0e": "down",
  "\x10": "up",
};

const KEY_TOKEN = /\x1b\[[0-9;]*[A-Za-z~]|\x1bO[A-Za-z]|\x1b|[\s\S]/gu;

export const decodeKeys = (chunk: string): string[] => Array.from(chunk.matchAll(KEY_TOKEN), ([token]) => NAMED[token] ?? token);

const labels: { [K in Target["kind"]]: (target: Extract<Target, { kind: K }>) => string } = {
  url: ({ url }) => url,
  file: ({ path }) => path,
  commit: ({ sha }) => sha,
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

const open = (state: State): Step => {
  const item = state.items[state.current];
  return item ? { state, effect: { kind: "open", item } } : stay(state);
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
  enter: open,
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

const reduceNoNvim = (state: State, target: NvimTarget, key: string): Step => {
  const back: State = { ...state, mode: { kind: "browse" } };
  const actions: Record<string, () => Step> = {
    w: () => ({ state, effect: { kind: "splitWindow", target } }),
    s: () => ({ state, effect: { kind: "splitPane", target } }),
    esc: () => stay(back),
    q: () => stay(back),
    "ctrl-c": () => quit(state),
  };
  return actions[key]?.() ?? stay(state);
};

export const reduce = (state: State, key: string): Step => {
  const mode = state.mode;
  if (mode.kind === "noNvim") {
    return reduceNoNvim(state, mode.target, key);
  }
  return mode.kind === "filter" ? reduceFilter(state, key) : reduceBrowse(state, key);
};
