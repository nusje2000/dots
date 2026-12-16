## Claude Code Specifics

### Subagent Models

- Named agents (definitions in `~/.claude/agents/` or plugins) pin `model:` and `effort:` in frontmatter: use those as defined, never pass a per-call model or effort override. New agent definitions also get a pinned model instead of inheriting the session model.
- General-purpose subagents (no named agent definition): Opus for judgment-heavy work (orchestration, review), Sonnet for implementation, Haiku for mechanical sweeps.

### Worktrees

- Working in a worktree always goes through the `EnterWorktree` tool, never a hand-run `git worktree add` worked on via `cd` or absolute paths: only `EnterWorktree` moves the session cwd, which the hooks report to `@agent_cwd` and the tmux pane border. For an existing branch, enter with `name`, check the branch out inside it, then delete the placeholder `worktree-<name>` branch.

### Background Tasks

- For long-running tunnels like `qrok`, run with `run_in_background` and stop with `TaskStop` when finished.
