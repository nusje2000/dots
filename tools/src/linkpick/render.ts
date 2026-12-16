import { type Candidate, fileLabel, isNvimTarget, type NvimTarget } from "./matches.ts";
import type { Cell, Row } from "./screen.ts";
import { type State, targetLabel, visibleIndices } from "./state.ts";

const RESET = "\x1b[0m";
export const MATCH = "\x1b[0;1;38;2;255;85;85m";
export const CURRENT = "\x1b[0;1;38;2;255;255;255;48;2;38;104;214m";
const STATUS = "\x1b[0;38;2;230;230;230;48;2;48;48;48m";
const STATUS_KEY = "\x1b[0;1;38;2;255;255;255;48;2;48;48;48m";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

type Fit = { text: string; used: number; full: boolean };

const fitSegment = (width: number) => (acc: Fit, segment: string): Fit => {
  if (acc.full) {
    return acc;
  }
  const used = acc.used + Bun.stringWidth(segment);
  return used > width ? { ...acc, full: true } : { text: acc.text + segment, used, full: false };
};

const truncate = (text: string, width: number) =>
  Array.from(segmenter.segment(text), ({ segment }) => segment).reduce(fitSegment(width), { text: "", used: 0, full: false }).text;

const covers = (item: Candidate, row: Row) =>
  item.line === row.line && item.start < row.offset + row.cells.length && row.offset < item.end;

const highlights = (state: State) =>
  new Map(
    visibleIndices(state).flatMap((index) => {
      const item = state.items[index];
      const style = index === state.current ? CURRENT : MATCH;
      return Array.from({ length: item.end - item.start }, (_, i): [string, string] => [`${item.line}:${item.start + i}`, style]);
    }),
  );

const paintCells = (row: Row, marks: Map<string, string>) =>
  row.cells.reduce(
    (acc, cell: Cell, i) => {
      const style = marks.get(`${row.line}:${row.offset + i}`) ?? cell.style;
      const prefix = style === acc.style ? "" : RESET + style;
      return { out: acc.out + prefix + cell.ch, style };
    },
    { out: RESET, style: "" },
  ).out;

const nvimLabel = (target: NvimTarget) => (target.kind === "file" ? fileLabel(target) : `commit ${target.sha.slice(0, 12)}`);

const itemLabel = (item: Candidate) => {
  const target = item.target;
  if (target.kind === "choice") {
    return `${item.text}  ${target.options.length} matches`;
  }
  return isNvimTarget(target) ? nvimLabel(target) : targetLabel(item);
};

const hint = (pairs: [string, string][]) =>
  pairs.map(([key, label]) => `${STATUS_KEY}${key}${STATUS} ${label}`).join("   ");

const statusParts = (state: State): { text: string; keys: string } => {
  const mode = state.mode;
  if (mode.kind === "noNvim") {
    return {
      text: ` no nvim covers ${nvimLabel(mode.target)}`,
      keys: hint([["w", "split view"], ["s", "split here"], ["esc", "back"]]),
    };
  }
  if (mode.kind === "choose") {
    return {
      text: ` ${mode.current + 1}/${mode.options.length}  ${mode.options[mode.current]?.label ?? ""}`,
      keys: hint([["j/k", "cycle"], ["1-9", "pick"], ["enter", mode.act.verb], ["esc", "back"]]),
    };
  }
  const visible = visibleIndices(state);
  if (mode.kind === "filter") {
    return { text: ` /${state.query}▏  ${visible.length} of ${state.items.length}`, keys: hint([["enter", "keep"], ["esc", "clear"]]) };
  }
  const item = state.items[state.current];
  if (!item) {
    return { text: ` nothing matches "${state.query}"`, keys: hint([["/", "filter"], ["q", "quit"]]) };
  }
  return {
    text: ` ${visible.indexOf(state.current) + 1}/${visible.length}  ${itemLabel(item)}`,
    keys: hint([["j/k", "move"], ["enter", "open"], ["y", "copy"], ["/", "filter"], ["q", "quit"]]),
  };
};

const statusLine = (state: State, width: number) => {
  const { text, keys } = statusParts(state);
  const keysWidth = Bun.stringWidth(keys.replace(/\x1b\[[0-9;]*m/g, "")) + 1;
  const showKeys = Bun.stringWidth(text) + keysWidth + 2 <= width;
  const body = truncate(text, showKeys ? width - keysWidth : width);
  const gap = " ".repeat(Math.max(0, width - Bun.stringWidth(body) - (showKeys ? keysWidth : 0)));
  return `${STATUS}${body}${gap}${showKeys ? `${keys} ` : ""}${RESET}`;
};

export const bottomTop = (rows: Row[], height: number) => Math.max(0, rows.length - height);

export const follow = (rows: Row[], item: Candidate | undefined, top: number, height: number) => {
  if (!item) {
    return top;
  }
  const first = rows.findIndex((row) => covers(item, row));
  const last = rows.findLastIndex((row) => covers(item, row));
  if (first === -1) {
    return top;
  }
  if (first < top) {
    return first;
  }
  return last >= top + height ? Math.min(last - height + 1, bottomTop(rows, height)) : top;
};

export const statusRow = (rows: Row[], state: State, height: number, top: number) => {
  const item = state.items[state.current];
  const bottom = rows[top + height - 1];
  return item && bottom && covers(item, bottom) ? 0 : height - 1;
};

export const render = (rows: Row[], state: State, width: number, height: number, top: number) => {
  const marks = highlights(state);
  const status = statusRow(rows, state, height, top);
  return Array.from({ length: height }, (_, r) => {
    if (r === status) {
      return statusLine(state, width);
    }
    const row = rows[top + r];
    return `${row ? paintCells(row, marks) : RESET}${RESET}\x1b[K`;
  }).join("\r\n");
};
