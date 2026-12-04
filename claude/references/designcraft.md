# DesignCraft + MCP

DesignCraft (`/Applications/DesignCraft.app`, installed and auto-updated by the ArtCraft Launcher) is a page-layout app. Claude drives it through the `designcraft-app` MCP server, which is `~/.local/bin/designcraft-cli mcp --connect 7979`: a thin client that needs a running app with its control socket open on `127.0.0.1:7979`. The CLI is installed by `bin/setup_craft.sh` (see `artcraft.md`).

## Starting the app

The control socket only opens when the app is started with `--control <port>` or with `DESIGNCRAFT_CONTROL_PORT=<port>` in its environment. DesignCraft has no preference for it.

Use the `designcraft` helper (`shell/designcraft.sh`, linked to `/usr/local/bin/designcraft` by `bin/setup_zsh.sh`):

| Command                         | Effect                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| `designcraft [FILE...]`         | Start with the socket (port `$DESIGNCRAFT_CONTROL_PORT`, default 7979); opens files if given |
| `designcraft status`            | Reports running with socket / running without socket / not running (exit 1 unless socket up) |
| `designcraft restart [FILE...]` | Quit and relaunch with the socket, e.g. after starting it from the Dock                      |

When the app is already listening, `designcraft FILE` opens the files in the running instance through the socket.

## Traps

- **Dock, Spotlight and Finder launches have no socket.** `launchctl setenv DESIGNCRAFT_CONTROL_PORT` does not reach apps started by LaunchServices (tested 2026-10-30). Adding `LSEnvironment` to the app's `Info.plist` breaks the code signature and is wiped by every launcher update. Start it from the shell instead.
- **The MCP server dies with the app.** Quitting or restarting DesignCraft disconnects `designcraft-app`; reconnect with `/mcp` after `designcraft restart`.
- **`render_page` can show the wrong document** when several are open: it renders the window in front, not the document the MCP just opened. Use `file.activate {index}` first or check `inspect_document`.
- **`documentFonts` in `open_document` counts a `Document Fonts/` folder next to the file**, not fonts embedded in it. `.designcraft` files never embed fonts; missing ones fall back silently (Poppins became Source Sans 3). `font.list` shows `source: installed|document|bundled` per font.
- **Placed images are linked by absolute path by default.** Copying a `.designcraft` file elsewhere keeps pointing at the original `Links/`; `links.list` shows it, `links.embed {asset}` makes the file self-contained.
- **IDML export** (`file.exportIdml`) embeds images but not fonts; native `.indd` export does not exist.
