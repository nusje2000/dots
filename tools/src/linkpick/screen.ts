export type Cell = { ch: string; width: number; style: string; link: string | null };

export type Row = { line: number; offset: number; cells: Cell[] };

type ParseState = { style: string; link: string | null; cells: Cell[] };

const TOKEN = /\x1b\[([0-9;:]*)m|\x1b\]8;[^;\x07\x1b]*;([^\x07\x1b]*)(?:\x1b\\|\x07)|\x1b\][^\x07\x1b]*(?:\x1b\\|\x07)|\x1b[^\[\]]?|[^\x1b]+/g;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const nextStyle = (style: string, seq: string, params: string) => {
  if (params === "" || params === "0") {
    return "";
  }
  return params.startsWith("0;") ? seq : style + seq;
};

const applySgr = (state: ParseState, seq: string, params: string): ParseState => ({
  ...state,
  style: nextStyle(state.style, seq, params),
});

const appendText = (state: ParseState, text: string): ParseState => ({
  ...state,
  cells: [
    ...state.cells,
    ...Array.from(segmenter.segment(text), ({ segment }) => ({
      ch: segment,
      width: Bun.stringWidth(segment),
      style: state.style,
      link: state.link,
    })),
  ],
});

const step = (state: ParseState, token: RegExpExecArray): ParseState => {
  const [seq, sgr, url] = token;
  if (sgr !== undefined) {
    return applySgr(state, seq, sgr);
  }
  if (url !== undefined) {
    return { ...state, link: url === "" ? null : url };
  }
  if (seq.startsWith("\x1b")) {
    return state;
  }
  return appendText(state, seq);
};

export const parseLine = (raw: string): Cell[] =>
  Array.from(raw.matchAll(TOKEN)).reduce(step, { style: "", link: null, cells: [] }).cells;

export const plainText = (cells: Cell[]) => cells.map((c) => c.ch).join("");

const wrapLine = (cells: Cell[], line: number, width: number): Row[] =>
  cells.reduce<{ rows: Row[]; used: number }>(
    (acc, cell, index) => {
      const current = acc.rows[acc.rows.length - 1];
      if (acc.used + cell.width > width && current.cells.length > 0) {
        return { rows: [...acc.rows, { line, offset: index, cells: [cell] }], used: cell.width };
      }
      current.cells.push(cell);
      return { rows: acc.rows, used: acc.used + cell.width };
    },
    { rows: [{ line, offset: 0, cells: [] }], used: 0 },
  ).rows;

export const toRows = (lines: Cell[][], width: number): Row[] =>
  lines.flatMap((cells, line) => wrapLine(cells, line, width));

export const parseCapture = (capture: string): Cell[][] =>
  capture.replace(/\n$/, "").split("\n").map(parseLine);
