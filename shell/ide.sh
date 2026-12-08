#!/usr/bin/env bash

set -e

PROJECTS_DIR=$(realpath "$HOME/projects")
SESSION=${IDE_SESSION:-main}

find_window() {
    tmux list-windows -t "=$SESSION" -F '#{window_id}	#{@project}' 2>/dev/null \
        | awk -F '\t' -v dir="$1" '$2 == dir { print $1; exit }'
}

create_window() {
    tmux has-session -t "=$SESSION" 2>/dev/null \
        && tmux new-window -d -t "=$SESSION:" -n "$2" -c "$1" -P -F '#{window_id}' \
        || tmux new-session -d -s "$SESSION" -n "$2" -c "$1" -P -F '#{window_id}'
}

open_window() {
    local dir=$1 win
    win=$(create_window "$dir" "$(basename "$dir")")
    tmux set -w -t "$win" @project "$dir"
    tmux set -w -t "$win" automatic-rename off
    echo "$win"
}

focus_window() {
    tmux select-window -t "$1"
    if [ -n "${TMUX:-}" ]; then
        tmux switch-client -t "=$SESSION"
        return
    fi
    tmux attach -t "=$SESSION"
}

goto_project() {
    local win
    win=$(find_window "$1")
    focus_window "${win:-$(open_window "$1")}"
}

shell_pane() {
    local pane cmd
    pane=${TMUX_PANE:-$(tmux display -p '#{pane_id}')}
    cmd=$(tmux display -p -t "$pane" '#{pane_current_command}')
    [[ "$cmd" =~ ^-?(zsh|bash|sh|fish)$ ]] || return 0
    echo "$pane"
}

cd_pane() {
    if [ -z "${TMUX:-}" ]; then
        goto_project "$1"
        return
    fi

    local pane
    pane=$(shell_pane)

    if [ -z "$pane" ]; then
        tmux display-message "ide: pane is busy, use ctrl-n in the picker to jump or open a window"
        return
    fi

    tmux send-keys -t "$pane" C-u "cd $(printf '%q' "$1")" Enter
}

picker_lines() {
    local open
    open=$(tmux list-windows -t "=$SESSION" -F '#{@project}' 2>/dev/null | awk 'NF' | sort -u)
    printf '%s\n' "$open" | awk -F/ 'NF { printf "%s\t* %s\n", $0, $NF }'
    find "$PROJECTS_DIR" -mindepth 1 -maxdepth 1 -type d | sort \
        | OPEN="$open" awk -F/ '
            BEGIN { n = split(ENVIRON["OPEN"], o, "\n"); for (i = 1; i <= n; i++) seen[o[i]] = 1 }
            !($0 in seen) { printf "%s\t  %s\n", $0, $NF }'
}

pick_project() {
    local out key dir
    out=$(picker_lines | fzf --delimiter='\t' --with-nth=2 --expect=ctrl-n \
        --prompt='project > ' --header='enter: cd here    ctrl-n: jump to or open window') || exit 0
    key=$(sed -n 1p <<<"$out")
    dir=$(sed -n 2p <<<"$out" | cut -f1)

    if [ -z "$dir" ]; then
        echo "[INFO] No project selected."
        exit 0
    fi

    if [ "$key" = "ctrl-n" ]; then
        goto_project "$dir"
        exit 0
    fi

    cd_pane "$dir"
    exit 0
}

new_project() {
    local PROJECT_NAME="$1"

    if [ -z "$PROJECT_NAME" ]; then
        read -p "Enter the new project name: " PROJECT_NAME
    fi

    cd "$PROJECTS_DIR"

    local PROJECT_DIR="$PROJECTS_DIR/$PROJECT_NAME"

    echo "Select a template for your new project:"
    select TEMPLATE in "Tanstack start" "Empty"; do
        case $TEMPLATE in
            "Tanstack start")
                echo "[INFO] Creating a new Tanstack project in $PROJECT_DIR"
                npx @tanstack/cli create "$PROJECT_NAME"
                cd "$PROJECT_DIR"

                cat <<EOF > "$PROJECT_DIR/.env"
DOCKER_COMPOSE_PORT=3000
EOF

                cat <<EOF > "$PROJECT_DIR/docker-compose.yml"
services:
  app:
    image: riotbyte/node:24
    command: npm run dev -- --host 0.0.0.0
    volumes:
      - .:/home/node/application
    ports:
      - "\$DOCKER_COMPOSE_PORT:3000"
EOF
                ;;
            "Empty")
                echo "[INFO] Creating an empty project in $PROJECT_DIR"
                mkdir -p "$PROJECT_DIR"
                ;;
            *)
                echo "[ERROR] Invalid template selected."
                exit 1
                ;;
        esac
        break
    done

    echo "[INFO] New project created at $PROJECT_DIR"
    cd_pane "$(realpath "$PROJECT_DIR")"
}

clone_project() {
    read -p "$1 appears to be a git project, would you like to clone this project? [Y/n] " -n 1 -r
    echo

    if [[ $REPLY =~ ^[Nn]$ ]]; then
        exit 1
    fi

    cd "$PROJECTS_DIR"
    git clone "$1"
    open_project "$(echo "$1" | sed -e 's/.*\///' -e 's/\.git$//')"
}

open_project() {
    if [ ! -d "$PROJECTS_DIR/$1" ]; then
        echo "[ERROR] No project found named $1 in path $PROJECTS_DIR."
        exit 1
    fi

    local PROJECT_DIR
    PROJECT_DIR=$(realpath "$PROJECTS_DIR/$1")
    echo "[INFO] Loading project $1 from path $PROJECT_DIR"
    cd_pane "$PROJECT_DIR"
}

if [ -z "$1" ]; then
    pick_project
fi

if [ "$1" == "new" ]; then
    new_project "$2"
    exit 0
fi

if [[ "$1" == git@* ]]; then
    clone_project "$1"
    exit 0
fi

open_project "$1"
