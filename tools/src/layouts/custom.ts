export type Cell = { width: number; height: number; x: number; y: number };

export const checksum = (body: string) =>
  Array.from(body)
    .reduce((sum, ch) => ((((sum >> 1) + ((sum & 1) << 15)) & 0xffff) + ch.charCodeAt(0)) & 0xffff, 0)
    .toString(16)
    .padStart(4, "0");

export const splitSizes = (total: number, parts: number) => {
  const available = total - (parts - 1);
  const base = Math.floor(available / parts);
  return Array.from({ length: parts }, (_, i) => base + (i < available % parts ? 1 : 0));
};

export const offsets = (start: number, sizes: number[]) => sizes.map((_, i) => start + sizes.slice(0, i).reduce((sum, size) => sum + size + 1, 0));

export const geometry = ({ width, height, x, y }: Cell) => `${width}x${height},${x},${y}`;

export const leaf = (cell: Cell, paneId: number) => `${geometry(cell)},${paneId}`;

const row = (cell: Cell, paneIds: number[]) => {
  if (paneIds.length === 1) {
    return leaf(cell, paneIds[0]);
  }
  const widths = splitSizes(cell.width, paneIds.length);
  const xs = offsets(cell.x, widths);
  return `${geometry(cell)}{${paneIds.map((id, i) => leaf({ ...cell, width: widths[i], x: xs[i] }, id)).join(",")}}`;
};

export const twoRowsBody = (width: number, height: number, paneIds: number[]) => {
  const window = { width, height, x: 0, y: 0 };
  if (paneIds.length === 1) {
    return leaf(window, paneIds[0]);
  }
  const split = Math.ceil(paneIds.length / 2);
  const heights = splitSizes(height, 2);
  const ys = offsets(0, heights);
  const top = row({ ...window, height: heights[0], y: ys[0] }, paneIds.slice(0, split));
  const bottom = row({ ...window, height: heights[1], y: ys[1] }, paneIds.slice(split));
  return `${geometry(window)}[${top},${bottom}]`;
};

export const twoRows = (width: number, height: number, paneIds: number[]) => {
  const body = twoRowsBody(width, height, paneIds);
  return `${checksum(body)},${body}`;
};
