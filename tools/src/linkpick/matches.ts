import { type Cell, plainText } from "./screen.ts";

export type FileTarget = { kind: "file"; path: string; line: number | null; col: number | null };

export type Target = { kind: "url"; url: string } | FileTarget;

export type Candidate = { line: number; start: number; end: number; text: string; target: Target };

const EXTENSIONS = [
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "lua", "py", "go", "rs", "md", "php", "twig",
  "yml", "yaml", "toml", "sh", "zsh", "bash", "css", "scss", "html", "vue", "svelte", "gleam",
  "cs", "java", "kt", "rb", "c", "h", "cpp", "hpp", "sql", "tf", "graphql", "gql", "txt", "conf",
  "ex", "exs", "xml", "ini", "lock", "neon", "dist",
].join("|");

const URL_RE = /\b(?:https?|ftp|file):\/\/[^\s<>"'`]+/g;

const FILE_RE = new RegExp(
  `(?<![\\w./~@+-])((?:~|\\.{1,2})?/?(?:[\\w.@+-]+/)*[\\w.@+-]*[\\w-]\\.(?:${EXTENSIONS}))(?::(\\d+)(?::(\\d+))?)?(?![\\w/.]*\\w)`,
  "g",
);

const TRAILING_PUNCT = /[.,;:!?'"]$/;

const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{", ">": "<" };

const count = (s: string, ch: string) => s.split(ch).length - 1;

const isUnbalancedCloser = (s: string) => {
  const last = s.slice(-1);
  const opener = PAIRS[last];
  return opener !== undefined && count(s, last) > count(s, opener);
};

const trimUrl = (url: string): string => {
  if (TRAILING_PUNCT.test(url) || isUnbalancedCloser(url)) {
    return trimUrl(url.slice(0, -1));
  }
  return url;
};

const optionalInt = (s: string | undefined) => (s === undefined ? null : Number.parseInt(s, 10));

const toTarget = (url: string): Target => {
  if (!url.startsWith("file://")) {
    return { kind: "url", url };
  }
  const parsed = new URL(url);
  return { kind: "file", path: decodeURIComponent(parsed.pathname), line: null, col: null };
};

const cellIndexer = (cells: Cell[]) => {
  const starts = cells.reduce(
    (acc, cell) => {
      acc.push(acc[acc.length - 1] + cell.ch.length);
      return acc;
    },
    [0],
  );
  return (utf16: number) => starts.findIndex((s) => s >= utf16);
};

const linkRuns = (cells: Cell[], line: number): Candidate[] =>
  cells.reduce<Candidate[]>((runs, cell, index) => {
    const last = runs[runs.length - 1];
    if (cell.link === null) {
      return runs;
    }
    if (last && last.end === index && cells[index - 1]?.link === cell.link) {
      return [...runs.slice(0, -1), { ...last, end: index + 1, text: last.text + cell.ch }];
    }
    return [...runs, { line, start: index, end: index + 1, text: cell.ch, target: toTarget(cell.link) }];
  }, []);

const regexMatches = (cells: Cell[], line: number): Candidate[] => {
  const text = plainText(cells);
  const cellAt = cellIndexer(cells);
  const urls = Array.from(text.matchAll(URL_RE), (m) => {
    const url = trimUrl(m[0]);
    return { line, start: cellAt(m.index), end: cellAt(m.index + url.length), text: url, target: toTarget(url) };
  });
  const files = Array.from(text.matchAll(FILE_RE), (m): Candidate => ({
    line,
    start: cellAt(m.index),
    end: cellAt(m.index + m[0].length),
    text: m[0],
    target: { kind: "file", path: m[1], line: optionalInt(m[2]), col: optionalInt(m[3]) },
  }));
  return [...urls, ...files];
};

const overlaps = (a: Candidate, b: Candidate) => a.line === b.line && a.start < b.end && b.start < a.end;

const dropOverlapping = (candidates: Candidate[]) =>
  candidates.reduce<Candidate[]>(
    (kept, candidate) => (kept.some((k) => overlaps(k, candidate)) ? kept : [...kept, candidate]),
    [],
  );

const byPosition = (a: Candidate, b: Candidate) => a.line - b.line || a.start - b.start;

export const findCandidates = (lines: Cell[][]): Candidate[] =>
  lines
    .flatMap((cells, line) => dropOverlapping([...linkRuns(cells, line), ...regexMatches(cells, line)]))
    .sort(byPosition);
