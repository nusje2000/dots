# Browser Automation (`agent-browser`)

Use `agent-browser` for web automation. Run `agent-browser --help` for all commands.

## Core workflow

1. `agent-browser open <url>` (navigate to page)
2. `agent-browser snapshot -i` (get interactive elements with refs `@e1`, `@e2`)
3. `agent-browser click @e1` / `fill @e2 "text"` (interact using refs)
4. Re-snapshot after page changes
5. `agent-browser close` (**always run this when finished**, including on failure or early exit). The Playwright Chromium session persists across CLI invocations and won't auto-exit; a forgotten session against an animated/WebGL page can burn 100%+ CPU indefinitely.
