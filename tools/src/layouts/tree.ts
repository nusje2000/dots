import { checksum, geometry, leaf, offsets, splitSizes, type Cell } from "./custom.ts";

export type Tree =
  | { kind: "pane"; id: number }
  | { kind: "leftright"; children: Tree[] }
  | { kind: "topbottom"; children: Tree[] };

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const raise = (message: string): never => {
  throw new Error(message);
};

const CLOSERS: Record<string, string> = { "{": "}", "[": "]" };

const parseChildren = (s: string, at: number, acc: Tree[]): [Tree[], number] => {
  const [child, next] = parseNode(s, at);
  return s[next] === "," ? parseChildren(s, next + 1, [...acc, child]) : [[...acc, child], next];
};

const parseNode = (s: string, at: number): [Tree, number] => {
  const head = /^\d+x\d+,\d+,\d+/.exec(s.slice(at)) ?? raise(`expected geometry at ${at}`);
  const after = at + head[0].length;
  const open = s[after];
  const closer = CLOSERS[open];
  if (closer) {
    const [children, end] = parseChildren(s, after + 1, []);
    return s[end] === closer
      ? [{ kind: open === "{" ? "leftright" : "topbottom", children }, end + 1]
      : raise(`expected ${closer} at ${end}`);
  }
  const id = /^,(\d+)/.exec(s.slice(after)) ?? raise(`expected pane id at ${after}`);
  return [{ kind: "pane", id: Number(id[1]) }, after + id[0].length];
};

export const parseLayout = (layout: string): Result<Tree> => {
  const body = layout.replace(/^[0-9a-f]{4},/, "");
  try {
    const [tree, end] = parseNode(body, 0);
    return end === body.length ? { ok: true, value: tree } : { ok: false, error: `trailing input at ${end}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

const layoutNode = (tree: Tree, cell: Cell): string => {
  if (tree.kind === "pane") {
    return leaf(cell, tree.id);
  }
  const horizontal = tree.kind === "leftright";
  const sizes = splitSizes(horizontal ? cell.width : cell.height, tree.children.length);
  const starts = offsets(horizontal ? cell.x : cell.y, sizes);
  const children = tree.children.map((child, i) =>
    layoutNode(child, horizontal ? { ...cell, width: sizes[i], x: starts[i] } : { ...cell, height: sizes[i], y: starts[i] }),
  );
  const [open, close] = horizontal ? ["{", "}"] : ["[", "]"];
  return `${geometry(cell)}${open}${children.join(",")}${close}`;
};

export const equalize = (width: number, height: number, tree: Tree) => {
  const body = layoutNode(tree, { width, height, x: 0, y: 0 });
  return `${checksum(body)},${body}`;
};
