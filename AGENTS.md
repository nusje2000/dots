# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

## Repository Overview

Personal dotfiles repository for macOS, Linux (Pop!OS), and WSL. Manages configuration for Neovim, Tmux, Zsh, Alacritty, and development tools (PHP, Node, Rust).

## Installation Commands

```bash
# Full installation (interactive)
./bin/update.sh

# Unattended installation (auto-yes)
./bin/update.sh -y

# Verbose output
./bin/update.sh -v

# Individual tool setup
./bin/setup_nvim.sh
./bin/setup_php.sh
./bin/setup_node.sh
./bin/setup_zsh.sh
```

## Architecture

### Where Things Live

- `bin/update.sh` sources most of the `bin/setup_*.sh` installers; shared helpers are in `bin/functions.sh`
- Neovim plugins are declared in `nvim/lua/nusje2000/plugins.lua` (`vim.pack`); versions are pinned in `nvim/nvim-pack-lock.json`, update with `:lua vim.pack.update()`
- Enabled LSP servers are listed in `nvim/after/plugin/lsp.lua`; per-server settings go in `nvim/after/lsp/<server>.lua`, merged over nvim-lspconfig
- `tools/` holds the tmux tools and is linked to `~/.tmux/tools`
- `agents/instructions/AGENTS.md` is the canonical global instructions file for coding agents (linked to `~/.config/agents/AGENTS.md`, `~/.gemini/config/AGENTS.md`, and imported by `~/.claude/CLAUDE.md`), so editing it affects every project
- `agents/personas/` holds canonical subagent personas; `bin/setup_agents.sh` links them to `~/.config/agents/personas/` and renders Claude agent files into `~/.claude/agents/`
- `agents/skills/` holds personal skills (`<name>/SKILL.md`); `bin/setup_agents.sh` links them into `~/.agents/skills/` (and from there into `~/.claude/skills/`)
- `agents/mcp/servers.json` declares shared MCP servers and tool permissions, and `agents/paths.json` declares shared directory read/write permissions (synced to Claude and Antigravity by `agents/mcp/sync-permissions.sh`)

### Configuration Pattern

Configuration files are symlinked from this repository to where each tool expects them (`~/.config/`, `~/.zshrc`, `~/.tmux.conf`, `~/.gitconfig`, `~/.config/agents/`, `~/.agents/skills/`, `~/.claude/`, `~/.gemini/config/`, commands in `/usr/local/bin`) using `link_file()` from `bin/functions.sh` (or `link_user_file()` in `bin/setup_agents.sh`).

### IDE Command

The `ide.sh` script works in one long-lived tmux session (`$IDE_SESSION`, default `main`), created on first use. By default it cds the current pane to the project (only when that pane runs a shell); ctrl-n in the picker jumps to the project's window or opens one. Windows are matched by their `@project` option (the project path), not by name:

```bash
ide                        # fzf picker: enter cds the current pane, ctrl-n jumps to or opens the project's window
ide <project-name>         # cd the current pane to a project in ~/projects/
ide new <project-name>     # Create new project from template
ide git@github.com/...     # Clone and open repository
```

Tmux: `prefix f` opens the picker in a popup, `prefix b` moves the current pane to its own window with nvim on the left and again back to its original spot (`tools/pane-to-window.sh` saves the origin window's layout and the pane's neighbour as pane options), `M-1..9` jumps to a window, `prefix u` opens linkpick (`tools/src/linkpick.ts`): an overlay that marks URLs, OSC 8 links and existing code files in the pane, `j`/`k` moves, `/` filters, `y` copies the link (resolved URL, email address, absolute path with line and column, or full commit hash), shift-enter and `Y` open or copy without closing the overlay, enter opens URLs in the browser and files in the nvim whose cwd is the deepest ancestor of the file (its window picker comes from `nvim/lua/nusje2000/linkpick.lua`, `v` vsplits); with no such nvim it offers split view (`w`) or split here (`s`). PDFs and images (`png`, `jpg`, `heic`, `tiff` and the like; lowercase extensions only) open in Preview instead (`xdg-open` on Linux). A relative path that does not exist from the pane's cwd is looked up by path suffix in the repo's files (`git ls-files --cached --others --exclude-standard`, `tools/src/linkpick/repofiles.ts`), so `linkpick/state.ts` or a bare `state.ts` still resolves; when several files match, enter switches to a pick mode (`j`/`k` cycles, `1-9` picks, `esc` goes back). It also marks commit hashes that exist in the pane's repo (opened in nvim via fugitive's `FugitiveFind`, so the nvim's cwd only matters for picking it) and references it turns into URLs: `#123` GitHub PR, `!123` GitLab MR, `KEY-123` Linear issue, `CU-abc123` ClickUp task, and `PR 123` / `MR 42` as GitHub PR / GitLab MR. Email addresses are marked too and open through `mailto:`. Any `linear.app` or `app.clickup.com` URL opens in the desktop app through its `linear://` / `clickup://` scheme (`tools/src/linkpick/apps.ts`), falling back to the browser when `open` cannot hand the scheme to anything. The `.nut.conf` below configures them: `github=` / `gitlab=` (`[host/]group/repo`; default is the `origin` remote when it is on github.com or a gitlab host; `off` disables), `linear=` (workspace slug; without it Linear stays off) with optional `linear_teams=` (comma-separated keys, otherwise any uppercase `KEY-123`; lowercase keys such as `riot-741` in branch names only resolve for listed teams), and `clickup=` / `commits=` (on unless `off`). tmux-fzf-url sits on `prefix U`. The window name carries an agent badge (`●` running, `⏸` waiting, `✻` delegating) from the `@agent_state` window option that `agents/tmux/agent_tmux_status.sh` sets.

The status bar only lists windows (status-left and status-right are emptied after tmux2k builds them); each pane's top border is its status line (window, title, git status of the pane's own directory; the active pane also shows Claude usage; the chat line has no display, use `prefix Enter` for its history). Border formats only read pane options: `#()` jobs in borders only refresh with the status timer, so `tools/pane-bar.sh daemon` (started from `.tmux.conf`, one per server, `restart` after editing it) polls every 3s and writes `@nut_color`, `@nut_text`, `@nut_prefix`, `@nut_git` per pane. A `.nut.conf` (globally git-ignored) in the pane's directory, its main worktree, or any parent sets `color=` (`#rrggbb`, `colourN` or a name) , `text=` (active segment text colour, default black or white by background brightness) and `prefix=` (any text, e.g. an icon); the fallback colour is `@nut_default_color`.

### Neovim LSP Keybindings

- `grr` - Show references (the other built-in `gr*` keys work too: `grn`, `gra`, `gri`, `grt`)
- `gd` - Go to definition
- `gD` - Go to type definition
- `gi` - Go to implementation
- `F2` - Rename symbol
- `F3` - Format document
- `F4` - Code actions
- `g?` - Show diagnostics

### Platform Detection

Scripts use `is_wsl()`, `is_osx()` from `functions.sh` to apply platform-specific configuration. macOS uses Homebrew; Linux uses apt.
