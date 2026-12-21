# Roadmap

Not built yet, grouped by area and roughly in the order wanted within each. The direction is a tmux companion for Claude Code: the page reads transcripts and types into the session's tmux pane, and relies less on the Agent SDK over time; the SDK route already runs only with `HEADLESS_CHAT=1`.

A test with a throwaway session in a detached tmux session checked the paste route: bracketed paste, then Enter 200 ms later. Slash commands such as `/rename` and `/context` ran even with Claude Code's own command menu open, because the exact name is the top match. A message ending in `@file` made Claude Code read that file before answering, even with its file picker open. Command runs and their output land in the transcript as `system` records with subtype `local_command`, which the page already shows.

A second test checked the editor route the same way, with Claude Code 2.1.332. Six-line messages, a message after a draft typed in the pane, a message sent while a tool call ran, and `/exit` all arrived as typed text, with no `<pasted_content>` tags; the message sent during the tool call was queued and delivered as Claude Code does for typed messages. Ctrl|Cmd+G with no message waiting opened the user's own editor, and a session started without the helper still got the paste.

## Notes

- Currently Editor kind of competes with message box. My original idea was that the editor would merge with message box as one entity if I choose so. 
- Edits to a reply. An edit mode where typing changes the reply. Notes follow the edits, and each edit goes out as a small `diff` block with Claude's original wording on the minus side. Typing directly in the rendered view comes last.

## Message box

- Ability to resize the message box. A drag handle on its top edge sets its height, kept in the browser; a double click or arrow down button restores the default. Later it should resize any way you want, which depends on the decisions about its editor.
- Speech to text. A microphone button in the message box that uses whatever the browser or the system offers at first, such as the dictation built into macOS.
- Slash command menu in the message box. The menu takes the session's skills from the transcript's `skill_listing` attachment, plus a short list of built-in commands that run without a picker: `/compact`, `/context`, `/clear`, `/rename <name>`, `/model <name>`. Commands that open a picker would open it in the terminal, so the menu leaves them out. `/clear` starts a new session ID, so the page would follow it to the new transcript.
- Minor: the hint in the New session view. The message box placeholder there still says Ctrl+G opens the last reply for notes, but a new session has no reply yet, so Ctrl+G does nothing. That view could say "Ctrl+Enter starts the session, Enter adds a line" instead.
- `@` file search in the message box. A server route lists the files in the session's folder, and the box offers them after `@` with fuzzy matching. The tmux paste carries `@path` unchanged.

## Page

- Tool activity. Show each tool call as one collapsed line with its result behind a click, without letting hundreds of calls bury the conversation. Smaller than existing collapse.
- Weekly usage beside the context bar. Transcripts never record plan limits, but Claude Code passes them to the status line command: `rate_limits.seven_day.used_percentage` and `resets_at`, with `five_hour` beside them. A small status line script would save that JSON for the page. The figure updates only while a terminal session is active, so the page shows its age.
- Headless and tmux chats look different. The sidebar chat icon, the status beside the message box and the session header each show the mode. The planned choice before going headless became the `HEADLESS_CHAT` setting, off by default.
- Skip laying out entries off screen. CSS `content-visibility: auto` on each entry lets the browser skip the layout and drawing of entries out of view, which helps once many earlier pages are loaded. It needs care first: off-screen entries get a placeholder height until drawn, so jumping to the bottom and keeping it there while entries arrive must wait for their real heights.
- Refine the context bar colour. The bar uses a light blue, `--context` in `public/style.css`, so it stands apart from the darker blue border of the selected row. The exact shade is not settled.

## Sessions

- Compress archived chats, and show them as usual. Archived transcripts never change, so archiving can compress them with zstd and unarchiving puts back the plain file that `claude --resume` needs. Node's built-in `zlib` reads it, so the page opens a compressed chat like any other.
- A hint for renaming. Double-clicking a title in the sidebar or the session header renames the session, but only the header's tooltip says so. The sidebar needs a light hint, such as a tooltip on a row's title, without spending room on a button.
- Fast compaction outside Claude Code. A compaction that keeps the chat, your prompts and Claude's replies, and drops every tool call and its result. It needs no model, so it can run offline. The first step is to find out how Claude Code's own compaction works. 
- Deterministic, offline compaction: research about libraries or local models that can do ultra fast word compaction without the need of a frontier model, something that uses dictionary semantics, or something similar
- Search across all chats with Ctrl|Cmd+K. A fuzzy search over every session, live and archived, matching prompts and replies as well as titles and folders. Moving through the results previews the matching part of each chat, and Enter opens the session at that spot. Transcripts grow to gigabytes, mostly tool output, so the server keeps an index of prompt and reply text only.
- Never lose a chat to Claude Code's cleanup. By default the server archives a session one day before Claude Code's `cleanupPeriodDays` limit would delete it, skipping open sessions. It checks when the service starts and then every hour, so a computer that was off for a while is covered before the first new session runs the cleanup. A full backup that copies each transcript as it grows is an optional extra flag.
- claude project management
- Fancy tmux commands or workflows started from web like
  - Temporarily tie another project (memories etc) to this project or session. Investigate best methods for this, could be temp symlinks that appear\disappear 
  - memory management linking, unlinking with a toggle similar as above

## tmux

- A faster terminal panel. Typing in the panel feels a little slower than in a terminal app, most visibly at the caret. First measure where the time goes: sending the key, tmux and Claude, and drawing. If drawing dominates, switch xterm.js to its GPU renderer, `@xterm/addon-webgl`, which draws on the GPU the way Ghostty does instead of with page elements. Plan: [plans/faster-terminal-panel.md](plans/faster-terminal-panel.md).
- Keep secrets off the tmux command line, or obfuscated it(preferred). The page starts each Claude session with `tmux new-session` and passes your login shell's environment as `-e NAME=value` arguments, tokens included. The tmux server keeps the command line of the session that started it, so those values show in any process listing, such as `ps` or `systemctl status`, for as long as the server runs, and each later start shows its own values while its client runs. The values could travel in the tmux client's own environment instead, with only the names on the command line through tmux's `update-environment` option, or in a file only you can read that a small wrapper loads before starting Claude.
- The page drives tmux. The page lists tmux sessions and windows with the Claude session running in each, and can bring a window to the front, open, close or rename one. Answering approvals and questions is done through the terminal panel, which shows Claude's real screen, so the page does not need to read Claude Code's screen layout with `tmux capture-pane`.

## Install

- An install command. One command that writes the systemd or launchd service with the right paths filled in.
- macOS permissions of its own. Sessions in the companion's tmux server get their macOS privacy permissions through the service's `node`, so granting one there grants it to every node script. A small app bundle that launchd starts in place of `node` would give the companion its own identity, so its permissions cover only its own sessions.

## Beyond this project

- A VS Code extension. The companion inside VS Code. A bigger project: it may need the code split into modules, and a decision on whether it lives in this repo or in a repo of its own.
- A Markdown editor for VS Code. A sister project: a Markdown editor built around my editor preferences and features, as a VS Code extension.
- A Markdown editor app. A sister project: the same editor, with the same preferences and features, as an app of its own.
- A Markdown app for iOS. A sister project with the same notation principles, and the good features this project develops over time.
- A remote control app for iOS. Drives the companion from an iPhone, designed to work local to local: from the phone straight to the computer running the companion.
