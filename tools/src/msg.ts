#!/usr/bin/env bun
// Tmux status-bar chat line. Any process pushes a short message here; the
// newest line renders in the status bar (msg_status.sh), and prefix+C-m opens
// this file's `history` subcommand as an fzf popup over the last 500 messages.

import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { run } from "./shared/proc.ts";
import { colorFromKey, dim, fg } from "./shared/ansi.ts";

const STORE = join(homedir(), ".local", "state", "tmux-msg", "messages.tsv");
const MAX_MESSAGES = 500;

type Message = { epochMs: number; source: string; text: string };

// --- store --------------------------------------------------------------
function readMessages(): Message[] {
  if (!existsSync(STORE)) return [];
  return readFileSync(STORE, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [epochMs, source, ...rest] = line.split("\t");
      return { epochMs: Number(epochMs), source: source ?? "", text: rest.join("\t") };
    });
}

// A compaction reads the whole file, then later renames a trimmed copy over
// it; without synchronization, a second process's appendFileSync landing in
// that gap gets silently discarded by the rename (verified: 40 concurrent
// pushes into an already-full store lost 2 without this lock, 0 with it).
// mkdirSync on a fixed path is atomic create-if-absent, so it doubles as a
// mutex; the critical section is a single append plus, rarely, a compaction,
// both sub-millisecond, so a tight retry beats a real IPC primitive here.
const LOCK_DIR = `${STORE}.lock`;
const LOCK_TIMEOUT_MS = 2000;

function withStoreLock<T>(fn: () => T): T {
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  while (true) {
    try {
      mkdirSync(LOCK_DIR);
      break;
    } catch {
      if (Date.now() > deadline) throw new Error("timed out waiting for the message store lock");
    }
  }
  try {
    return fn();
  } finally {
    rmdirSync(LOCK_DIR);
  }
}

// Compaction writes the trimmed content to a sibling temp file and renames it
// over the store, so a concurrent `tail` (msg_status.sh) never observes a
// half-written file, only the old version or the new one.
function compactStore(): void {
  const lines = readFileSync(STORE, "utf8").split("\n").filter(Boolean);
  if (lines.length <= MAX_MESSAGES) return;
  const tmpFile = join(dirname(STORE), `.messages.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(tmpFile, `${lines.slice(-MAX_MESSAGES).join("\n")}\n`);
  renameSync(tmpFile, STORE);
}

function appendMessage(message: Message): void {
  mkdirSync(dirname(STORE), { recursive: true });
  withStoreLock(() => {
    appendFileSync(STORE, `${message.epochMs}\t${message.source}\t${message.text}\n`);
    compactStore();
  });
}

// --- source resolution ----------------------------------------------------
// Every linked worktree shares the main worktree's git-common-dir, so peeling
// it back to the main worktree's directory name collapses worktree siblings
// onto one project source instead of fragmenting the chat line per worktree.
function deriveProjectName(gitDirAbs: string): string {
  const base = basename(gitDirAbs);
  const name = base === ".git" || base === ".bare" ? basename(dirname(gitDirAbs)) : base;
  return name.endsWith(".git") ? name.slice(0, -4) : name;
}

async function resolveSource(cwd: string): Promise<string> {
  const common = await run(["git", "rev-parse", "--git-common-dir"], { cwd });
  if (!common.ok || !common.stdout.trim()) return basename(cwd);
  return deriveProjectName(resolve(cwd, common.stdout.trim()));
}

// --- push -------------------------------------------------------------------
function parseArgs(argv: string[]): { source: string | null; words: string[] } {
  const sourceIdx = argv.indexOf("--source");
  if (sourceIdx === -1) return { source: null, words: argv };
  return {
    source: argv[sourceIdx + 1] ?? null,
    words: [...argv.slice(0, sourceIdx), ...argv.slice(sourceIdx + 2)],
  };
}

// A tab or newline in either field would corrupt the TSV row layout, so both
// the message and a caller-supplied --source get the same treatment.
const collapseWhitespace = (s: string) => s.replace(/\s+/g, " ").trim();

async function cmdPush(argv: string[]): Promise<number> {
  const { source, words } = parseArgs(argv);
  const message = collapseWhitespace(words.join(" "));
  if (!message) {
    console.error("usage: msg.ts push [--source <name>] <message words...>");
    return 1;
  }
  const resolvedSource = source ? collapseWhitespace(source) || "unknown" : await resolveSource(process.cwd());
  appendMessage({ epochMs: Date.now(), source: resolvedSource, text: message });
  await run(["tmux", "refresh-client", "-S"]);
  return 0;
}

// --- history ------------------------------------------------------------
const pad2 = (n: number) => String(n).padStart(2, "0");

function formatTimestamp(epochMs: number): string {
  const d = new Date(epochMs);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())} ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
}

// Raw message rides along after a tab so --with-nth can hide it while enter
// still recovers the untruncated text to copy.
function renderRow(m: Message): string {
  const time = dim(formatTimestamp(m.epochMs));
  const tag = fg(colorFromKey(m.source), `[${m.source}]`);
  return `${time} ${tag} ${m.text}\t${m.text}`;
}

async function copyVia(cmd: string[], text: string): Promise<boolean> {
  try {
    const proc = Bun.spawn(cmd, { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
    proc.stdin.write(text);
    proc.stdin.end();
    return (await proc.exited) === 0;
  } catch {
    return false;
  }
}

async function copyToClipboard(text: string): Promise<void> {
  if (process.platform === "darwin") {
    await copyVia(["pbcopy"], text);
    return;
  }
  const copiedWayland = await copyVia(["wl-copy"], text);
  if (copiedWayland) {
    return;
  }
  await copyVia(["xclip", "-selection", "clipboard"], text);
}

// fzf reads its UI from /dev/tty directly, not stdin; with no controlling
// terminal it blocks forever trying to open it instead of failing fast, so
// this has to be checked before spawning rather than caught afterward.
function hasControllingTty(): boolean {
  try {
    closeSync(openSync("/dev/tty", "r+"));
    return true;
  } catch {
    return false;
  }
}

async function cmdHistory(): Promise<number> {
  const messages = readMessages();
  if (messages.length === 0) {
    await run(["tmux", "display-message", "no messages"]);
    return 0;
  }
  if (!hasControllingTty()) {
    console.error("msg history: no controlling tty, run this from inside the tmux popup");
    return 1;
  }

  const rows = [...messages].reverse().map(renderRow).join("\n");
  try {
    const fzf = Bun.spawn(
      ["fzf", "--ansi", "--layout=reverse", "--no-sort", "--prompt", "msg> ", "--delimiter", "\t", "--with-nth", "1"],
      { stdin: "pipe", stdout: "pipe", stderr: "inherit" },
    );
    fzf.stdin.write(rows);
    fzf.stdin.end();
    const output = await new Response(fzf.stdout).text();
    await fzf.exited;
    const raw = output.split("\n")[0]?.split("\t")[1]?.trim();
    if (!raw) {
      return 0;
    }
    await copyToClipboard(raw);
    await run(["tmux", "display-message", "message copied"]);
    return 0;
  } catch {
    return 0;
  }
}

// --- main ---------------------------------------------------------------
const [, , cmd, ...rest] = process.argv;

if (cmd === "push") {
  process.exit(await cmdPush(rest));
}

if (cmd === "history") {
  process.exit(await cmdHistory());
}

console.error("usage: msg.ts {push [--source <name>] <message...>|history}");
process.exit(1);
