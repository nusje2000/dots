# ArtCraft apps and CLIs

The ArtCraft Launcher installs and auto-updates the apps in `/Applications` (`CADCraft`, `DesignCraft`, `PhotoCraft`, `SoundCraft`, `VectorCraft`), but not their CLIs. Each app has a matching `<app>-cli` (e.g. `vectorcraft-cli`) in the `storytold/<app>` GitHub release, used for headless runs and as the MCP server.

## Installing the CLIs

`bin/setup_craft.sh` (also run by `bin/update.sh`) installs `~/.local/bin/<app>-cli` for every `*Craft.app` in `/Applications`:

- Version-matched to the installed app (`CFBundleShortVersionString`), so rerun it after the launcher updates an app; an up-to-date CLI is skipped
- Downloads `<app>-cli-<version>-macos-universal.zip` with `gh`, verifies it against the release's `SHA256SUMS.txt`, strips the quarantine flag

## Control sockets and MCP

Every app opens a control socket only when started with `--control <port>` or `<APP>_CONTROL_PORT=<port>`; Dock/Finder launches never do (see `designcraft.md`). The CLIs connect differently (read from the 2026-10-30 binaries, only DesignCraft verified end to end):

| App         | MCP invocation                                                      | Notes                                                                       |
| ----------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| DesignCraft | `designcraft-cli mcp --connect 7979`                                | Wired up as `designcraft-app`; helper `designcraft`, see `designcraft.md`   |
| SoundCraft  | `soundcraft-cli mcp --connect PORT`                                 | Same model as DesignCraft                                                   |
| VectorCraft | `vectorcraft-cli mcp --connect ADDR` or `--headless`                | Defaults to 7979 (clashes with DesignCraft); app wants automation root args |
| PhotoCraft  | `photocraft-cli mcp --bridge 127.0.0.1:<port> --control-token-file` | Token-file auth, different model                                            |
| CADCraft    | unknown                                                             | Reads `CADCRAFT_CONTROL_PORT`; no `mcp` usage string found                  |

Give each app its own port before registering more than one MCP server.
