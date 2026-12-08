#!/usr/bin/env bash

source $(dirname "$0")/functions.sh

# Installs the matching <app>-cli for every ArtCraft app in /Applications (the launcher installs the apps, not the CLIs)
function install_craft_cli() {
    local APP=$1
    local NAME=$(basename "$APP" .app | tr '[:upper:]' '[:lower:]')
    local VERSION=$(plutil -extract CFBundleShortVersionString raw "$APP/Contents/Info.plist")
    local TARGET="$HOME/.local/bin/$NAME-cli"
    local ZIP="$NAME-cli-$VERSION-macos-universal.zip"

    if [[ -x $TARGET && $("$TARGET" --version 2>/dev/null) == *"$VERSION"* ]]; then
        success "$NAME-cli $VERSION has already been installed"

        return 0
    fi

    loading "Installing $NAME-cli $VERSION..."

    local TMP=$(mktemp -d)

    if ! gh release download "v$VERSION" -R "storytold/$NAME" -D "$TMP" -p "$ZIP" -p SHA256SUMS.txt; then
        info "No $ZIP release asset for $NAME, skipping"
        rm -rf "$TMP"

        return 0
    fi

    if ! (cd "$TMP" && grep " $ZIP\$" SHA256SUMS.txt | shasum -a 256 -c - > /dev/null); then
        info "Checksum mismatch for $ZIP, skipping"
        rm -rf "$TMP"

        return 1
    fi

    unzip -oq "$TMP/$ZIP" -d "$TMP"
    mkdir -p "$HOME/.local/bin"
    mv "$TMP/${ZIP%.zip}/$NAME-cli" "$TARGET"
    xattr -d com.apple.quarantine "$TARGET" 2> /dev/null || true
    rm -rf "$TMP"

    success "$NAME-cli $VERSION has been installed"
}

function setup_craft() {
    if ! is_osx; then
        return 0
    fi

    brew_install_if_missing gh

    local APP
    for APP in /Applications/*Craft.app; do
        [[ $APP == *"ArtCraft Launcher.app" ]] || install_craft_cli "$APP"
    done
}

setup_craft
