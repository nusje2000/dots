#!/usr/bin/env bash

source "$(dirname "$0")/functions.sh"

SKIP_MCP=false
for arg in "$@"; do
    [ "$arg" = "--skip-mcp" ] && SKIP_MCP=true
done

link_user_file() {
    local source_path target_path
    source_path=$(realpath "$1")
    target_path="$2"

    mkdir -p "$(dirname "$target_path")"

    if [ -L "$target_path" ] && [ "$(readlink "$target_path")" = "$source_path" ]; then
        debug "$target_path already points to $source_path"
        return 0
    fi

    if [ -L "$target_path" ]; then
        rm -f "$target_path"
    elif [ -e "$target_path" ]; then
        if ! confirm "$target_path already exists, remove it?"; then
            return 1
        fi
        rm -rf "$target_path"
    fi

    ln -s "$source_path" "$target_path"
    success "Linked $target_path -> $source_path"
}

if ! command_exists claude; then
    loading "Installing claude..."
    curl -fsSL https://claude.ai/install.sh | bash
    success "claude has been installed"
else
    success "claude has already been installed"
fi

if is_osx; then
    if ! command_exists terminal-notifier; then
        brew_install_if_missing terminal-notifier
    else
        success "terminal-notifier is already installed"
    fi
fi

if ! command_exists agent-browser; then
    loading "Installing agent-browser..."
    npm install -g agent-browser
    success "agent-browser has been installed"
else
    success "agent-browser has already been installed"
fi

mkdir -p "$HOME/.cache/agent-state" "$HOME/.local/share/agent-tmux" "$HOME/.local/bin"
link_user_file "$PROJECT_DIR/agents/tmux/agent_hook.sh"        "$HOME/.local/share/agent-tmux/agent_hook.sh"
link_user_file "$PROJECT_DIR/agents/tmux/agent_tmux_status.sh" "$HOME/.local/share/agent-tmux/agent_tmux_status.sh"
link_user_file "$PROJECT_DIR/agents/tmux/agent_pane_border.sh" "$HOME/.local/share/agent-tmux/agent_pane_border.sh"
link_user_file "$PROJECT_DIR/agents/tmux/agent_title.sh"       "$HOME/.local/share/agent-tmux/agent_title.sh"
link_user_file "$PROJECT_DIR/agents/tmux/agent_set_title.sh"   "$HOME/.local/share/agent-tmux/agent_set_title.sh"
link_user_file "$PROJECT_DIR/agents/tmux/agent_set_title.sh"   "$HOME/.local/bin/agent-title"
link_user_file "$PROJECT_DIR/agents/tmux/claude_usage_status.sh" "$HOME/.local/share/agent-tmux/claude_usage_status.sh"

link_user_file "$PROJECT_DIR/agents/instructions/AGENTS.md"         "$HOME/.config/agents/AGENTS.md"
link_user_file "$PROJECT_DIR/agents/instructions/claude-overlay.md" "$HOME/.config/agents/claude-overlay.md"
link_user_file "$PROJECT_DIR/agents/instructions/references"        "$HOME/.config/agents/references"
link_user_file "$PROJECT_DIR/agents/personas"                       "$HOME/.config/agents/personas"

mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills"
if [ -d "$PROJECT_DIR/agents/skills" ]; then
    for skill_dir in "$PROJECT_DIR/agents/skills"/*/; do
        [ -f "${skill_dir}SKILL.md" ] || continue
        skill_name=$(basename "$skill_dir")
        link_user_file "${skill_dir%/}" "$HOME/.agents/skills/$skill_name"
    done
fi
if [ -d "$HOME/projects/AI/skills" ]; then
    for skill_dir in "$HOME/projects/AI/skills"/*/; do
        [ -f "${skill_dir}SKILL.md" ] || continue
        skill_name=$(basename "$skill_dir")
        link_user_file "${skill_dir%/}" "$HOME/.agents/skills/$skill_name"
    done
fi

for skill_dir in "$HOME/.agents/skills"/*/; do
    [ -f "${skill_dir}SKILL.md" ] || continue
    skill_name=$(basename "$skill_dir")
    target="$HOME/.claude/skills/$skill_name"
    desired="../../.agents/skills/$skill_name"
    if [ -L "$target" ] && [ "$(readlink "$target")" = "$desired" ]; then
        continue
    fi
    if [ -L "$target" ]; then
        rm -f "$target"
    elif [ -e "$target" ]; then
        if ! confirm "$target already exists, remove it?"; then
            continue
        fi
        rm -rf "$target"
    fi
    ln -s "$desired" "$target"
    success "Linked $target -> $desired"
done

link_user_file "$PROJECT_DIR/agents/adapters/claude/settings.json" "$HOME/.claude/settings.json"
link_user_file "$PROJECT_DIR/agents/instructions/CLAUDE.md"        "$HOME/.claude/CLAUDE.md"

for legacy in \
    "$HOME/.agents/AGENTS.md" \
    "$HOME/.agents/claude-overlay.md" \
    "$HOME/.agents/references" \
    "$HOME/.agents/personas" \
    "$HOME/.claude/output-styles" \
    "$HOME/.claude/references" \
    "$HOME/.claude/cc_hook.sh" \
    "$HOME/.claude/cc_tmux_status.sh" \
    "$HOME/.claude/cc_pane_border.sh" \
    "$HOME/.claude/cc_usage_status.sh" \
    "$HOME/.claude/cc_picker.sh"; do
    if [ -L "$legacy" ]; then
        rm -f "$legacy"
        info "Removed legacy symlink $legacy"
    fi
done

"$PROJECT_DIR/agents/adapters/claude/render-agents.sh" "$PROJECT_DIR/agents/personas" "$HOME/.claude/agents"
success "Rendered Claude agents from canonical personas"

link_user_file "$PROJECT_DIR/agents/instructions/AGENTS.md"        "$HOME/.gemini/config/AGENTS.md"
link_user_file "$PROJECT_DIR/agents/adapters/gemini/hooks.json"    "$HOME/.gemini/config/hooks.json"
link_user_file "$PROJECT_DIR/agents/adapters/gemini/skills.json"   "$HOME/.gemini/config/skills.json"

if [ "$SKIP_MCP" = "false" ]; then
    "$PROJECT_DIR/agents/mcp/sync-mcp.sh"
fi

"$PROJECT_DIR/agents/adapters/gemini/sync-settings.sh"
"$PROJECT_DIR/agents/mcp/sync-permissions.sh"
