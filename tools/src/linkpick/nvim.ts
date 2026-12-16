import { readdirSync, realpathSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { basename, join, resolve } from "node:path";
import { run } from "../shared/proc.ts";

export type NvimInstance = {
  paneId: string;
  windowId: string;
  sessionId: string;
  activity: number;
  cwd: string;
  socket: string;
};

export type Origin = { windowId: string; sessionId: string };

type Proc = { pid: number; comm: string };

export type ProcTree = { byPid: Map<number, Proc>; children: Map<number, number[]> };

const covers = (cwd: string, file: string) => file === cwd || file.startsWith(cwd.endsWith("/") ? cwd : `${cwd}/`);

const rank = (origin: Origin) => (a: NvimInstance, b: NvimInstance) =>
  b.cwd.length - a.cwd.length ||
  Number(b.windowId === origin.windowId) - Number(a.windowId === origin.windowId) ||
  Number(b.sessionId === origin.sessionId) - Number(a.sessionId === origin.sessionId) ||
  b.activity - a.activity;

export const chooseNvim = (instances: NvimInstance[], file: string, origin: Origin): NvimInstance | null =>
  instances.filter((i) => covers(i.cwd, file)).sort(rank(origin))[0] ?? null;

export const resolvePath = (path: string, cwd: string, home: string) =>
  path === "~" || path.startsWith("~/") ? join(home, path.slice(1)) : resolve(cwd, path);

export const parsePs = (output: string): ProcTree =>
  output
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/))
    .flatMap((m) => (m ? [{ pid: Number(m[1]), ppid: Number(m[2]), comm: m[3] }] : []))
    .reduce<ProcTree>(
      (tree, { pid, ppid, comm }) => {
        tree.byPid.set(pid, { pid, comm });
        tree.children.set(ppid, [...(tree.children.get(ppid) ?? []), pid]);
        return tree;
      },
      { byPid: new Map(), children: new Map() },
    );

const descendants = (tree: ProcTree, pid: number): number[] => [
  pid,
  ...(tree.children.get(pid) ?? []).flatMap((child) => descendants(tree, child)),
];

export const nvimPidsUnder = (tree: ProcTree, pid: number) =>
  descendants(tree, pid).filter((p) => basename(tree.byPid.get(p)?.comm ?? "") === "nvim");

const listDir = (dir: string) => {
  try {
    return readdirSync(dir).map((name) => join(dir, name));
  } catch {
    return [];
  }
};

const socketDirs = () => [
  ...listDir(join(tmpdir(), `nvim.${userInfo().username}`)),
  ...(process.env.XDG_RUNTIME_DIR ? [process.env.XDG_RUNTIME_DIR] : []),
];

const socketsByPid = () =>
  new Map(
    socketDirs()
      .flatMap(listDir)
      .flatMap((path): [number, string][] => {
        const m = basename(path).match(/^nvim\.(\d+)\.0$/);
        return m ? [[Number(m[1]), path]] : [];
      }),
  );

export const canonical = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

export const remoteExpr = (socket: string, expr: string, timeoutMs = 1000) =>
  run(["nvim", "--server", socket, "--remote-expr", expr], { timeoutMs });

const askCwd = async (socket: string) => {
  const { stdout, ok } = await remoteExpr(socket, "getcwd()", 800);
  return ok && stdout.trim() !== "" ? canonical(stdout.trim()) : null;
};

type PaneRow = { paneId: string; pid: number; windowId: string; sessionId: string; activity: number };

const listPanes = async (): Promise<PaneRow[]> => {
  const { stdout } = await run([
    "tmux", "list-panes", "-a", "-F", "#{pane_id}\t#{pane_pid}\t#{window_id}\t#{session_id}\t#{window_activity}",
  ]);
  return stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [paneId, pid, windowId, sessionId, activity] = line.split("\t");
      return { paneId, pid: Number(pid), windowId, sessionId, activity: Number(activity) };
    });
};

export const discoverNvims = async (): Promise<NvimInstance[]> => {
  const [panes, ps] = await Promise.all([listPanes(), run(["ps", "-A", "-o", "pid=,ppid=,comm="])]);
  const tree = parsePs(ps.stdout);
  const sockets = socketsByPid();
  const found = panes.flatMap((pane) =>
    nvimPidsUnder(tree, pane.pid).flatMap((pid) => {
      const socket = sockets.get(pid);
      return socket ? [{ pane, socket }] : [];
    }),
  );
  const withCwd = await Promise.all(
    found.map(async ({ pane, socket }) => {
      const cwd = await askCwd(socket);
      return cwd ? [{ paneId: pane.paneId, windowId: pane.windowId, sessionId: pane.sessionId, activity: pane.activity, cwd, socket }] : [];
    }),
  );
  return withCwd.flat();
};
