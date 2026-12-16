import type { Ref, Tracker } from "./config.ts";
import { type Cell, plainText } from "./screen.ts";

export type UrlTarget = { kind: "url"; url: string };

export type EmailTarget = { kind: "email"; address: string };

export type FileTarget = { kind: "file"; path: string; line: number | null; col: number | null };

export type CommitTarget = { kind: "commit"; sha: string; root: string; gitDir: string };

export type PreviewTarget = { kind: "preview"; path: string };

export type NvimTarget = FileTarget | CommitTarget;

export type PathTarget = FileTarget | PreviewTarget;

export type Choice = { label: string; target: PathTarget };

export type ChoiceTarget = { kind: "choice"; options: [Choice, Choice, ...Choice[]] };

export type OpenTarget = UrlTarget | EmailTarget | PreviewTarget | NvimTarget;

export type Target = OpenTarget | ChoiceTarget;

export const fromChoices = (choices: Choice[]): PathTarget | ChoiceTarget | null => {
  const [first, second, ...rest] = choices;
  if (!first) {
    return null;
  }
  return second ? { kind: "choice", options: [first, second, ...rest] } : first.target;
};

export const isNvimTarget = (target: Target): target is NvimTarget => target.kind === "file" || target.kind === "commit";

export type ShaTarget = { kind: "sha"; sha: string };

export type RawTarget = UrlTarget | EmailTarget | FileTarget | Ref | ShaTarget;

export const fileLabel = (target: FileTarget) =>
  [target.path, target.line, target.col].filter((part) => part !== null).join(":");

export type Candidate<T = Target> = { line: number; start: number; end: number; text: string; target: T };

const EXTENSIONS = [
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "lua", "py", "go", "rs", "md", "php", "twig",
  "yml", "yaml", "toml", "sh", "zsh", "bash", "css", "scss", "html", "vue", "svelte", "gleam",
  "cs", "java", "kt", "rb", "c", "h", "cpp", "hpp", "sql", "tf", "graphql", "gql", "txt", "conf",
  "ex", "exs", "xml", "ini", "lock", "neon", "dist",
];

const PREVIEW_EXTENSIONS = ["pdf", "png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "tif", "tiff", "bmp"];

const EXTENSION_RE = [...EXTENSIONS, ...PREVIEW_EXTENSIONS].join("|");

export const isPreviewable = (path: string) => PREVIEW_EXTENSIONS.includes(path.split(".").pop() ?? "");

const URL_RE = /\b(?:https?|ftp|file):\/\/[^\s<>"'`]+/g;

const EMAIL_RE = /(?<![\w.+%-])[\w.+%-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w@/-]|[.:]\w)/g;

const FILE_RE = new RegExp(
  `(?<![\\w./~@+-])((?:~|\\.{1,2})?/?(?:[\\w.@+-]+/)*[\\w.@+-]*[\\w-]\\.(?:${EXTENSION_RE}))(?::(\\d+)(?::(\\d+))?)?(?![\\w/.]*\\w)`,
  "g",
);

const REF_PATTERNS: [Tracker, RegExp][] = [
  ["clickup", /(?<![\w-])CU-([0-9a-z]+)(?![0-9a-z])/g],
  ["linear", /(?<![\w-])([A-Za-z][A-Za-z0-9]{1,9}-\d+)(?!\w)(?!-\d)/g],
  ["github", /(?<![\w-])PR #?(\d+)(?!\w)/g],
  ["gitlab", /(?<![\w-])MR !?(\d+)(?!\w)/g],
  ["github", /(?<![\w&#/])#(\d+)(?!\w)/g],
  ["gitlab", /(?<![\w!])!(\d+)(?!\w)/g],
];

const SHA_RE = /(?<![\w./:#-])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![\w./-])/g;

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

const toTarget = (url: string): UrlTarget | FileTarget => {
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

type Hit = { index: number; text: string; target: RawTarget };

const hits = (text: string, re: RegExp, toHit: (m: RegExpExecArray) => Omit<Hit, "index">): Hit[] =>
  Array.from(text.matchAll(re), (m) => ({ index: m.index, ...toHit(m) }));

const linkRuns = (cells: Cell[], line: number): Candidate<RawTarget>[] =>
  cells.reduce<Candidate<RawTarget>[]>((runs, cell, index) => {
    const last = runs[runs.length - 1];
    if (cell.link === null) {
      return runs;
    }
    if (last && last.end === index && cells[index - 1]?.link === cell.link) {
      return [...runs.slice(0, -1), { ...last, end: index + 1, text: last.text + cell.ch }];
    }
    return [...runs, { line, start: index, end: index + 1, text: cell.ch, target: toTarget(cell.link) }];
  }, []);

const regexMatches = (cells: Cell[], line: number): Candidate<RawTarget>[] => {
  const text = plainText(cells);
  const cellAt = cellIndexer(cells);
  const urls = hits(text, URL_RE, (m) => {
    const url = trimUrl(m[0]);
    return { text: url, target: toTarget(url) };
  });
  const emails = hits(text, EMAIL_RE, (m) => ({ text: m[0], target: { kind: "email", address: m[0] } }));
  const files = hits(text, FILE_RE, (m) => ({
    text: m[0],
    target: { kind: "file", path: m[1], line: optionalInt(m[2]), col: optionalInt(m[3]) },
  }));
  const refs = REF_PATTERNS.flatMap(([tracker, re]) =>
    hits(text, re, (m) => ({ text: m[0], target: { kind: "ref", tracker, id: m[1] } })),
  );
  const shas = hits(text, SHA_RE, (m) => ({ text: m[0], target: { kind: "sha", sha: m[0] } }));
  return [...urls, ...emails, ...files, ...refs, ...shas].map((hit) => ({
    line,
    start: cellAt(hit.index),
    end: cellAt(hit.index + hit.text.length),
    text: hit.text,
    target: hit.target,
  }));
};

const overlaps = (a: Candidate<RawTarget>, b: Candidate<RawTarget>) => a.line === b.line && a.start < b.end && b.start < a.end;

const dropOverlapping = (candidates: Candidate<RawTarget>[]) =>
  candidates.reduce<Candidate<RawTarget>[]>(
    (kept, candidate) => (kept.some((k) => overlaps(k, candidate)) ? kept : [...kept, candidate]),
    [],
  );

const byPosition = (a: Candidate<RawTarget>, b: Candidate<RawTarget>) => a.line - b.line || a.start - b.start;

export const findCandidates = (lines: Cell[][]): Candidate<RawTarget>[] =>
  lines
    .flatMap((cells, line) => dropOverlapping([...linkRuns(cells, line), ...regexMatches(cells, line)]))
    .sort(byPosition);
