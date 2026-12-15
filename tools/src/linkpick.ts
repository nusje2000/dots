#!/usr/bin/env bun
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { match } from "./shared/match.ts";
import { run } from "./shared/proc.ts";
import { type LinkConfig, refUrl } from "./linkpick/config.ts";
import { loadConfig, type Repo, repoAt, repoFiles, verifyCommits } from "./linkpick/context.ts";
import {
  type Candidate,
  type FileTarget,
  findCandidates,
  fromChoices,
  isNvimTarget,
  isPreviewable,
  type NvimTarget,
  type OpenTarget,
  type PathTarget,
  type RawTarget,
  type Target,
} from "./linkpick/matches.ts";
import { isBareRelative, type RepoFiles, suffixMatches } from "./linkpick/repofiles.ts";
import { canonical, chooseNvim, discoverNvims, resolvePath } from "./linkpick/nvim.ts";
import { copyToClipboard, openInNvim, openLink, openPreview, splitPane, splitWindow } from "./linkpick/open.ts";
import { bottomTop, follow, render } from "./linkpick/render.ts";
import { parseCapture, toRows } from "./linkpick/screen.ts";
import { decodeKeys, type Effect, initialState, reduce, type State } from "./linkpick/state.ts";

type PaneInfo = {
  width: number;
  height: number;
  cwd: string;
  command: string;
  windowId: string;
  sessionId: string;
};

const REMOTE_COMMANDS = new Set(["ssh", "mosh-client", "mosh", "et", "autossh"]);

const HISTORY_LINES = 3000;

const LAUNCH = join(import.meta.dir, "..", "launch.sh");

const tmux = (...args: string[]) => run(["tmux", ...args]);

const paneInfo = async (pane: string): Promise<PaneInfo> => {
  const { stdout } = await tmux(
    "display-message", "-p", "-t", pane,
    "#{pane_width}\t#{pane_height}\t#{pane_current_path}\t#{pane_current_command}\t#{window_id}\t#{session_id}",
  );
  const [width, height, cwd, command, windowId, sessionId] = stdout.trim().split("\t");
  return { width: Number(width), height: Number(height), cwd, command, windowId, sessionId };
};

const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

type Env = {
  info: PaneInfo;
  local: boolean;
  repo: Repo | null;
  config: LinkConfig;
  commits: Map<string, string>;
  files: RepoFiles | null;
};

const pathTarget = (target: FileTarget, path: string): PathTarget =>
  isPreviewable(path) ? { kind: "preview", path: canonical(path) } : { ...target, path: canonical(path) };

const repoTarget = (target: FileTarget, files: RepoFiles | null): Target | null => {
  if (!files || !isBareRelative(target.path)) {
    return null;
  }
  const choices = suffixMatches(files, target.path)
    .map((label) => ({ label, path: join(files.root, label) }))
    .filter(({ path }) => isFile(path))
    .map(({ label, path }) => ({ label, target: pathTarget(target, path) }));
  return fromChoices(choices);
};

const fileTarget = (target: FileTarget, env: Env): Target | null => {
  if (!env.local) {
    return null;
  }
  const path = resolvePath(target.path, env.info.cwd, homedir());
  return isFile(path) ? pathTarget(target, path) : repoTarget(target, env.files);
};

const commitTarget = (sha: string, env: Env): Target | null => {
  const full = env.commits.get(sha);
  return full && env.repo ? { kind: "commit", sha: full, root: env.repo.root, gitDir: env.repo.gitDir } : null;
};

const urlTarget = (url: string | null): Target | null => (url === null ? null : { kind: "url", url });

const resolveTarget = (target: RawTarget, env: Env): Target | null =>
  match(target, {
    url: (url) => url,
    email: (email) => email,
    file: (file) => fileTarget(file, env),
    ref: (ref) => urlTarget(refUrl(ref, env.config)),
    sha: ({ sha }) => commitTarget(sha, env),
  });

const rawShas = (candidates: Candidate<RawTarget>[]) => [
  ...new Set(candidates.flatMap(({ target }) => (target.kind === "sha" ? [target.sha] : []))),
];

const hasBareFiles = (candidates: Candidate<RawTarget>[]) =>
  candidates.some(({ target }) => target.kind === "file" && isBareRelative(target.path));

const environment = async (info: PaneInfo, candidates: Candidate<RawTarget>[]): Promise<Env> => {
  const local = !REMOTE_COMMANDS.has(info.command);
  const repo = await repoAt(info.cwd);
  const config = await loadConfig(info.cwd, repo);
  const commits = local && repo && config.commits ? await verifyCommits(repo, rawShas(candidates)) : new Map<string, string>();
  const files = local && repo && hasBareFiles(candidates) ? await repoFiles(repo) : null;
  return { info, local, repo, config, commits, files };
};

const resolveCandidates = async (candidates: Candidate<RawTarget>[], info: PaneInfo): Promise<Candidate[]> => {
  const env = await environment(info, candidates);
  return candidates.flatMap((candidate) => {
    const target = resolveTarget(candidate.target, env);
    return target ? [{ ...candidate, target }] : [];
  });
};

const nvimScope = (target: NvimTarget) => (target.kind === "file" ? target.path : target.root);

const capture = async (pane: string, info: PaneInfo) => {
  const { stdout } = await tmux("capture-pane", "-p", "-e", "-J", "-S", `-${HISTORY_LINES}`, "-t", pane);
  const lines = parseCapture(stdout);
  return { rows: toRows(lines, info.width), items: await resolveCandidates(findCandidates(lines), info) };
};

const start = async (pane: string, client: string) => {
  const info = await paneInfo(pane);
  const { items } = await capture(pane, info);
  if (items.length === 0) {
    await tmux("display-message", "-c", client, "linkpick: nothing to open in this pane");
    return;
  }
  await tmux(
    "display-popup", "-c", client, "-t", pane, "-E", "-B",
    "-x", "#{popup_pane_left}", "-y", "#{popup_pane_bottom}",
    "-w", String(info.width), "-h", String(info.height),
    `'${LAUNCH}' linkpick ui '${pane}' '${client}'`,
  );
};

const ui = async (pane: string, client: string) => {
  const info = await paneInfo(pane);
  const { rows, items } = await capture(pane, info);
  const out = process.stdout;
  let top = bottomTop(rows, info.height);
  const draw = (state: State) => {
    top = follow(rows, state.items[state.current], top, info.height);
    out.write(`\x1b[H${render(rows, state, info.width, info.height, top)}`);
  };
  const finish = () => {
    out.write("\x1b[?25h");
    process.exit(0);
  };

  const openInEditor = async (state: State, target: NvimTarget, keep: boolean): Promise<State | null> => {
    const nvim = chooseNvim(await discoverNvims(), nvimScope(target), info);
    if (!nvim) {
      return { ...state, mode: { kind: "noNvim", target, keep } };
    }
    await openInNvim(nvim, target, client);
    return keep ? state : null;
  };

  const openExternal = (target: Exclude<OpenTarget, NvimTarget>) =>
    match(target, {
      url: ({ url }) => openLink(url),
      email: ({ address }) => openLink(`mailto:${address}`),
      preview: ({ path }) => openPreview(path),
    });

  const openItem = async (state: State, target: OpenTarget, keep: boolean): Promise<State | null> => {
    if (isNvimTarget(target)) {
      return openInEditor(state, target, keep);
    }
    await openExternal(target);
    return keep ? state : null;
  };

  const after = (state: State, keep: boolean) => (): State | null => (keep ? state : null);

  const perform = (state: State, effect: Effect): Promise<State | null> =>
    match(effect, {
      none: async () => state,
      quit: async () => null,
      open: ({ target, keep }) => openItem(state, target, keep),
      copy: ({ text, keep }) => copyToClipboard(text).then(after(state, keep)),
      splitWindow: ({ target, keep }) => splitWindow(pane, target).then(after(state, keep)),
      splitPane: ({ target, keep }) => splitPane(pane, target).then(after(state, keep)),
    });

  const handleKey = async (state: State, key: string): Promise<State | null> => {
    const step = reduce(state, key);
    return perform(step.state, step.effect);
  };

  let state: State | null = initialState(items);
  let queue = Promise.resolve();
  out.write("\x1b[?25l");
  draw(state);
  process.stdin.setRawMode(true);
  process.stdin.on("data", (chunk: Buffer) => {
    queue = queue.then(async () => {
      const next = await decodeKeys(chunk.toString("utf8")).reduce<Promise<State | null>>(
        async (acc, key) => {
          const current = await acc;
          return current ? handleKey(current, key) : null;
        },
        Promise.resolve(state),
      );
      if (!next) {
        finish();
        return;
      }
      state = next;
      draw(state);
    });
  });
};

const [command, pane, client] = process.argv.slice(2);

const commands: Record<string, () => Promise<void>> = {
  start: () => start(pane, client),
  ui: () => ui(pane, client),
};

const main = commands[command ?? ""];
if (!main || !pane || !client) {
  console.error("usage: linkpick.ts {start|ui} <pane-id> <client>");
  process.exit(1);
}
await main();
