# Faster terminal panel

- **Status:** planned on 2026-12-21, not started.
- **Roadmap entry:** "A faster terminal panel", under [tmux](../ROADMAP.md#tmux).
- **Line numbers** are from `main` at 3278cb3 (version 0.5.2).

## Goal
Typing in the panel feels a little slower than in a terminal app, and it shows most at the caret.
- First, measure where the time goes.
- Switch xterm.js to its GPU renderer, `@xterm/addon-webgl`, only if drawing turns out to be the slowest part.

## Context
- How one key travels today:
  - **Page:** xterm's `onData` sends a POST. Only one POST is in flight at a time, and keys typed meanwhile wait in a batch (`public/terminal.js:103-110`).
  - **Server:** `POST /api/tmux/:name/input` (`src/tmux-web/routes.ts:76-95`) writes `send-keys -H` to the control client's stdin. The POST answers only after tmux replies (`src/tmux-web/control.ts:80-90`).
  - **Way back:** `%output` is decoded (`control.ts:148-153`), sent as base64 in an SSE `output` event (`routes.ts:46`), then the page runs `JSON.parse`, `atob` and `term.write` (`terminal.js:65`).
- Facts checked on 2026-12-21:
  - **Renderer:** xterm.js 6.0.0 has no renderer addon loaded, so it draws with page elements (the DOM renderer). `@xterm/addon-webgl` is not installed. Its latest release is 0.19.0.
  - **Caret:** Claude uses the real terminal cursor (`cursor_flag=1` on a live tmux-web session), so the caret you see is xterm's own cursor.
  - **Synchronized output:** xterm.js 6 supports it (`CSI ? 2026 h`), and the Claude Code 2.1.353 binary contains that sequence. Step 2 checks whether Claude actually sends it while you type.

## Design decisions (do NOT revisit)
1. **Measure before changing anything.**
   - The timing code lives on branch `terminal-timing`, in a git worktree outside the clone, and is never merged.
   - Why: `public/` is served live from the clone, so editing it there would change the 7878 page in the middle of a test. That already happened once, with the `pointer` bug.
2. **Seven segments per key:**
   - in the page
   - to the server
   - to tmux
   - tmux and Claude
   - back to the page
   - parse
   - draw
3. **Meaning of "drawing dominates":** the panel's extra time is the total minus tmux and Claude, because a terminal app pays that part too. Drawing dominates if draw is the largest share of that extra time, at the median.
4. **tmux and Claude are measured separately.**
   - A session running `cat` next to the Claude session gives tmux's own share.
   - The rest is Claude redrawing its screen, which no change to the panel can remove.
5. **WebGL only if decision 3 holds.** Installing the addon still needs a separate yes to the `npm install`.
6. **WebGL failure:** if WebGL2 is missing or its context is lost, the panel goes back to the DOM renderer and logs this through `report()` in the page log.
7. **Any other slow part:** report the numbers and the matching fix (step 5b), and build nothing until the user says go.

## Files
- **On the timing branch only:**
  - `public/terminal.js` (156 lines)
  - `src/tmux-web/routes.ts` (124)
  - `src/tmux-web/control.ts` (197)
- **New, in a scratch folder outside the clone.** The scripts from earlier tests no longer exist.
  - `cdp.mjs`: a CDP client on Node's built-in WebSocket
  - `measure.mjs`: presses keys, collects the timing marks, prints medians and p95
  - `claude-haiku.sh`: the `CLAUDE_BIN` wrapper adding `--model haiku --strict-mcp-config`
  - `sessions.txt`: the id of every test session, written as each one is made
- **If WebGL goes ahead:**
  - modified: `package.json`, `package-lock.json`, `web/xterm.js` (2 lines), `public/terminal.js`, `README.md`, `ROADMAP.md` (this entry only)

## Step 1: worktree and dev server
- **Worktree:** `git -C <clone> worktree add -b terminal-timing <scratch>/cwc-timing main`. Link the clone's `node_modules` into it, then `npm --prefix <scratch>/cwc-timing run build` creates `public/vendor`.
- **Dev server** runs from the worktree with `env -i HOME USER LOGNAME SHELL=/bin/zsh TMPDIR PATH PORT=7880 TMUX_SOCKET=cwc-test TERMINAL_TIMING=1 CLAUDE_BIN=<scratch>/claude-haiku.sh`. It runs in the background, and its log has a timestamp on every line.
- **Throwaway Haiku session:**
  - started in `<scratch>/sessions` inside `tmux -L cwc-prep`, outside any folder with a `.mcp.json`, so no MCP servers start
  - one message, then `/exit`
  - its id added to `sessions.txt`
  - joined from the page, so it reopens in `cwc-test`
- **Floor session:** `tmux -L cwc-test new-session -d -s echo-floor -- cat`.

## Step 2: timing marks (branch only)
- **Page, with `?timing` in the URL.** For each key it records:
  - `keydown` (`event.timeStamp`, from a capture listener on the panel)
  - `onData`
  - POST sent and POST answered
  - the first `output` event after that
  - the `term.write` callback
  - the next `term.onRender`
  - the end of that frame, with the frame's style and layout time from `long-animation-frame`
- **Server, with `TERMINAL_TIMING=1`.** It records:
  - POST received
  - `send-keys` written
  - tmux's reply
  - the first `%output` after that

  These times go back in the POST reply, and in an extra `t` field of the `output` event.
- **One clock:** both sides use `performance.timeOrigin + performance.now()` on the same machine. As a check, page to server plus server to page must add up to the POST's round trip, within 1 ms.
- **Per key, also:**
  - how many `%output` chunks and renders the key caused
  - whether the output had `?2026h`/`?2026l` and `?25l`/`?25h` (cursor hide and show)

  Several renders for one key, with the cursor hidden in between, would be caret flicker rather than delay.
- **Results:** medians and p95 per segment go through `report()`, so they land in the dev server log and nobody copies anything. `window.terminalTiming.show(name)` points the panel at `echo-floor`.

## Step 3: runs (DOM renderer, Claude session and then the `cat` session)
- **A. Headless Chromium** over CDP:
  - 100 keys, 150 ms apart
  - a burst of 30 keys, 20 ms apart
  - real key codes, because a letter's raw char code reads as an F-key
- **B. The same in a visible Chromium window:** headless may draw without the GPU, which would misjudge both renderers. A window shows for about 2 minutes.
- **C. The user, in their own browser:** open http://127.0.0.1:7880/?timing, join the throwaway chat, and type a sentence in the panel. If "in the page" comes out much slower than in run B, repeat in a private window with extensions off.

## Step 4: report
- **What gets reported:** per segment, the median and p95 for Claude and for `cat`, for runs A, B and C, plus renders per key and whether Claude used synchronized output.
- **The verdict** uses decision 3.

## Step 5a: WebGL, if drawing dominates
- **Ask first:** `npm --prefix <clone> install --save-dev @xterm/addon-webgl@0.19.0`.
- **Where the work happens:** a second worktree, on branch `terminal-webgl`. The 7878 page only changes when the branch is merged and the clone updated.
- **`web/xterm.js`:** `export { WebglAddon } from '@xterm/addon-webgl'`.
- **`public/terminal.js`:** after `term.open(container)`, once fonts are loaded:
  ```js
  document.fonts.ready.then(() => {
    try { const gl = new WebglAddon(); gl.onContextLoss(() => gl.dispose()); term.loadAddon(gl) }
    catch (error) { report('terminal', `drawing without the GPU: ${error.message}`, name) }
  })
  ```
  Why wait for the fonts: the addon draws glyphs into a texture with whatever font is active when it loads.
- **Re-measure:** runs A, B and C again, with before and after per segment.
- **Visual checks:**
  - colours, bold and dim
  - selection and copy
  - box drawing
  - emoji and wide characters
  - the cursor
  - moving the window to another display

## Step 5b: if something else dominates (no build without a go)
- **In the page:** the `long-animation-frame` entries name the scripts that ran. If a private window is fast, an extension is the cause, and the fix is in the browser's settings, with no code change.
- **To the server or to tmux:** answer the POST without waiting for tmux's reply (`control.ts:89`, `await Promise.all(sends)`) and keep logging errors.
- **Back to the page:** find what holds back the SSE write.
- **tmux and Claude:** that is Claude's own redraw. A terminal app pays it too.
- **Caret flicker:** the fix depends on what the chunks show.

## Verification
- `npm --prefix <scratch>/cwc-timing run check` passes.
- The 7878 page stays untouched: `git -C <clone> status` shows no change from the runs.

## Cleanup: every test Claude session goes
- **End Claude:** end each test Claude with `/exit` in the panel, so Claude Code removes its entry in `~/.claude/sessions/`.
- **Stop programs:** stop the dev server and Chromium by their pids.
- **Stop tmux:** `tmux -L cwc-test kill-server` and `tmux -L cwc-prep kill-server` also end `echo-floor` and any Claude still running.
- **Trash the files** with `/usr/bin/trash`, never with the page's delete (it runs `rm`) and never by archiving:
  - the test project folder under `~/.claude/projects/`, the one named after `<scratch>/sessions`
  - any copy under `~/.claude/archive/`
  - every file or folder named after a test session id elsewhere in `~/.claude`, such as `file-history`, `session-env`, `debug` and `todos`. List them with `find ~/.claude -maxdepth 2 -name '<id>*'`.
- **Check:**
  - `GET /api/sessions` on 7878 lists no id from `sessions.txt`
  - `find` finds none of them
- **Left in place:**
  - `~/.claude/history.jsonl` keeps one line per test prompt, because editing it while other sessions write to it is risky. Remove those lines only if asked.
  - The worktrees and branches stay until the user asks.

## Docs and context
- **README, if WebGL lands:**
  - row `public/terminal.js` (line 268): "draws on the GPU with the WebGL addon, or with page elements without it"
  - row `web/xterm.*` (line 270): add the addon
- **ROADMAP.md:** remove the entry and its link to this plan when the work is done. If something else dominates, reword the entry with the measured result.
- **This plan:** update its status as steps finish.
- **Claude's project memory for this repo:** the numbers, the verdict, and how to re-run the timing.
- No commits unless the user asks.

## Transcript
Planned in Claude Code session `814fc043-ee98-460e-8309-6d04a4d0c3e1`: `~/.claude/projects/<the ~/code project folder>/814fc043-ee98-460e-8309-6d04a4d0c3e1.jsonl`.
