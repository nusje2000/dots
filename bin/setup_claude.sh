#!/usr/bin/env bash

source $(dirname "$0")/functions.sh

if ! command_exists claude; then
    loading "Installing claude..."
    curl -fsSL https://claude.ai/install.sh | bash
    success "claude has been installed"
else
    success "claude has already been installed"
fi


if is_osx; then
    brew_install_if_missing terminal-notifier
fi

mkdir -p "$HOME/.claude/cc_state"
link_file "$PROJECT_DIR/claude/cc_hook.sh"        "$HOME/.claude/cc_hook.sh"
link_file "$PROJECT_DIR/claude/cc_tmux_status.sh" "$HOME/.claude/cc_tmux_status.sh"
link_file "$PROJECT_DIR/claude/cc_pane_border.sh" "$HOME/.claude/cc_pane_border.sh"
link_file "$PROJECT_DIR/claude/cc_usage_status.sh" "$HOME/.claude/cc_usage_status.sh"

if ! command_exists agent-browser; then
    loading "Installing agent-browser..."
    npm install -g agent-browser
    success "agent-browser has been installed"
else
    success "agent-browser has already been installed"
fi

link_file "$PROJECT_DIR/claude/settings.json" "$HOME/.claude/settings.json"
link_file "$PROJECT_DIR/claude/global-claude.md" "$HOME/.claude/CLAUDE.md"
link_file "$PROJECT_DIR/claude/output-styles" "$HOME/.claude/output-styles"
link_file "$PROJECT_DIR/claude/references" "$HOME/.claude/references"

mkdir -p "$HOME/.claude/agents"
for agent in "$PROJECT_DIR"/claude/agents/*.md; do
    link_file "$agent" "$HOME/.claude/agents/$(basename "$agent")"
done

function claude_mcp_exists() {
    NAME=$1

    if jq -e --arg NAME "$NAME" '.mcpServers[$NAME]' ~/.claude.json > /dev/null; then
        return 0
    else
        return 1
    fi
}

if ! claude_mcp_exists "context7"; then
    info "Adding context7 MCP to claude..."
    TOKEN=$(op read "op://Private/Context7/Saved on context7.com/API Key - Claude Code")
    claude mcp add --transport http --scope user context7 https://mcp.context7.com/mcp --header "CONTEXT7_API_KEY: $TOKEN"
    success "Added context7 MCP to claude"
else
    success "context7 MCP already exists in claude"
fi

if ! claude_mcp_exists "home-assistant"; then
    info "Adding home-assistant MCP to claude..."
    TOKEN=$(op read "op://Private/Home Assistant/API Key - Claude Code")
    claude mcp add --transport http --scope user home-assistant http://localhost:8123/api/claude --header "Authorization: Bearer $TOKEN"
    success "Added home-assistant MCP to claude"
else
    success "home-assistant MCP already exists in claude"
fi

if ! claude_mcp_exists "notion"; then
    info "Adding notion MCP to claude..."
    claude mcp add --scope user --transport http notion https://mcp.notion.com/mcp
    success "Added context7 MCP to claude"
else
    success "context7 MCP already exists in claude"
fi
