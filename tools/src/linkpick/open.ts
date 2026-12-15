import { dirname, join } from "node:path";
import { openUrl, run } from "../shared/proc.ts";
import { appUrl } from "./apps.ts";
import type { FileTarget, NvimTarget } from "./matches.ts";
import { type NvimInstance, remoteExpr } from "./nvim.ts";

const shellQuote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

const jumpArg = (target: FileTarget) => {
  if (target.line === null) {
    return [];
  }
  return [target.col === null ? `+${target.line}` : `'+call cursor(${target.line},${target.col})'`];
};

const luaCall = (fn: string, ...args: string[]) =>
  `lua require("nusje2000.linkpick").${fn}(${args.map((arg) => JSON.stringify(arg)).join(", ")})`;

const nvimCommand = (target: NvimTarget) =>
  target.kind === "file"
    ? ["nvim", ...jumpArg(target), "--", shellQuote(target.path)].join(" ")
    : ["nvim", "-c", shellQuote(luaCall("show_commit", target.sha, target.gitDir))].join(" ");

const tmux = (...args: string[]) => run(["tmux", ...args]);

const message = (text: string) => tmux("display-message", text);

const projectRoot = async (path: string) => {
  const { stdout, ok } = await run(["git", "-C", dirname(path), "rev-parse", "--show-toplevel"]);
  return ok ? stdout.trim() : dirname(path);
};

const openInApp = async (url: string) => {
  const app = appUrl(url);
  return app !== null && (await openUrl(app)).ok;
};

export const openLink = async (url: string) => {
  if (await openInApp(url)) {
    return undefined;
  }
  const { ok } = await openUrl(url);
  return ok ? undefined : message(`linkpick: could not open ${url}`);
};

const clipboardCommand = () => (process.platform === "darwin" ? ["pbcopy"] : ["tmux", "load-buffer", "-w", "-"]);

export const copyToClipboard = async (text: string) => {
  await tmux("set-buffer", "--", text);
  const { ok } = await run(clipboardCommand(), { stdin: text });
  return message(ok ? `linkpick: copied ${text}` : `linkpick: could not copy ${text}`);
};

export const openPreview = async (path: string) => {
  const { ok } = await run(process.platform === "darwin" ? ["open", "-a", "Preview", path] : ["xdg-open", path]);
  return ok ? undefined : message(`linkpick: could not open ${path}`);
};

const remoteCall = (target: NvimTarget) =>
  target.kind === "file"
    ? `luaeval('require("nusje2000.linkpick").open(_A[1], _A[2], _A[3])', ${JSON.stringify([target.path, target.line ?? 0, target.col ?? 0])})`
    : `luaeval('require("nusje2000.linkpick").open_commit(_A[1], _A[2])', ${JSON.stringify([target.sha, target.gitDir])})`;

export const openInNvim = async (nvim: NvimInstance, target: NvimTarget, client: string) => {
  await tmux("switch-client", "-c", client, "-t", nvim.paneId);
  await tmux("select-window", "-t", nvim.paneId);
  await tmux("select-pane", "-t", nvim.paneId);
  const { ok, stdout } = await remoteExpr(nvim.socket, remoteCall(target));
  return ok ? undefined : message(`linkpick: nvim in ${nvim.paneId} did not respond ${stdout.trim()}`);
};

const typeInto = async (pane: string, command: string) => {
  await tmux("send-keys", "-t", pane, "-l", command);
  await tmux("send-keys", "-t", pane, "Enter");
};

const newNvimPane = async (beside: string, root: string, target: NvimTarget) => {
  const { stdout } = await tmux("split-window", "-hb", "-t", beside, "-c", root, "-P", "-F", "#{pane_id}");
  const nvimPane = stdout.trim();
  await typeInto(nvimPane, nvimCommand(target));
  return nvimPane;
};

const rootOf = (target: NvimTarget) => (target.kind === "file" ? projectRoot(target.path) : Promise.resolve(target.root));

export const splitPane = async (pane: string, target: NvimTarget) => {
  await newNvimPane(pane, await rootOf(target), target);
};

export const splitWindow = (pane: string, target: NvimTarget) =>
  run([join(import.meta.dir, "..", "..", "pane-to-window.sh"), pane, nvimCommand(target)]);
