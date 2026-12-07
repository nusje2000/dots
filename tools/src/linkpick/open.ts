import { basename, dirname } from "node:path";
import { openUrl, run } from "../shared/proc.ts";
import type { FileTarget } from "./matches.ts";
import { type NvimInstance, remoteExpr } from "./nvim.ts";

const shellQuote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

const jumpArg = (target: FileTarget) => {
  if (target.line === null) {
    return [];
  }
  return [target.col === null ? `+${target.line}` : `'+call cursor(${target.line},${target.col})'`];
};

const nvimCommand = (target: FileTarget) => ["nvim", ...jumpArg(target), "--", shellQuote(target.path)].join(" ");

const tmux = (...args: string[]) => run(["tmux", ...args]);

const message = (text: string) => tmux("display-message", text);

const projectRoot = async (path: string) => {
  const { stdout, ok } = await run(["git", "-C", dirname(path), "rev-parse", "--show-toplevel"]);
  return ok ? stdout.trim() : dirname(path);
};

export const openLink = async (url: string) => {
  const { ok } = await openUrl(url);
  return ok ? undefined : message(`linkpick: could not open ${url}`);
};

export const openInNvim = async (nvim: NvimInstance, target: FileTarget, client: string) => {
  await tmux("switch-client", "-c", client, "-t", nvim.paneId);
  await tmux("select-window", "-t", nvim.paneId);
  await tmux("select-pane", "-t", nvim.paneId);
  const args = JSON.stringify([target.path, target.line ?? 0, target.col ?? 0]);
  const { ok, stdout } = await remoteExpr(nvim.socket, `luaeval('require("nusje2000.linkpick").open(_A[1], _A[2], _A[3])', ${args})`);
  return ok ? undefined : message(`linkpick: nvim in ${nvim.paneId} did not respond ${stdout.trim()}`);
};

const typeInto = async (pane: string, command: string) => {
  await tmux("send-keys", "-t", pane, "-l", command);
  await tmux("send-keys", "-t", pane, "Enter");
};

const newNvimPane = async (beside: string, root: string, target: FileTarget) => {
  const { stdout } = await tmux("split-window", "-hb", "-t", beside, "-c", root, "-P", "-F", "#{pane_id}");
  const nvimPane = stdout.trim();
  await typeInto(nvimPane, nvimCommand(target));
  return nvimPane;
};

export const splitPane = async (pane: string, target: FileTarget) => {
  await newNvimPane(pane, await projectRoot(target.path), target);
};

export const splitWindow = async (pane: string, target: FileTarget) => {
  const root = await projectRoot(target.path);
  const { stdout } = await tmux("display-message", "-p", "-t", pane, "#{window_id}");
  await tmux("set", "-p", "-t", pane, "@origin_window", stdout.trim());
  await tmux("break-pane", "-s", pane, "-n", basename(root));
  await tmux("set", "-w", "-t", pane, "@project", root);
  await tmux("set", "-w", "-t", pane, "automatic-rename", "off");
  const nvimPane = await newNvimPane(pane, root, target);
  await tmux("set", "-p", "-t", pane, "@nvim_pane", nvimPane);
};
