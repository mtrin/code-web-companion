# Roadmap

Not built yet, grouped by area and roughly in the order wanted within each. The direction is a tmux companion for Claude Code: the page reads transcripts and types into the session's tmux pane, and relies less on the Agent SDK over time; the SDK route already runs only with `HEADLESS_CHAT=1`.

A test with a throwaway session in a detached tmux session checked the paste route: bracketed paste, then Enter 200 ms later. Slash commands such as `/rename` and `/context` ran even with Claude Code's own command menu open, because the exact name is the top match. A message ending in `@file` made Claude Code read that file before answering, even with its file picker open. Command runs and their output land in the transcript as `system` records with subtype `local_command`, which the page already shows.

A second test checked the editor route the same way, with Claude Code 2.1.332. Six-line messages, a message after a draft typed in the pane, a message sent while a tool call ran, and `/exit` all arrived as typed text, with no `<pasted_content>` tags; the message sent during the tool call was queued and delivered as Claude Code does for typed messages. Ctrl+G with no message waiting opened the user's own editor, and a session started without the helper still got the paste.

## Notes

- Notes on any reply, not only the last. Let any reply open the notes view in place, store notes per reply, and group them in the sent message under a short header per reply. Older and Newer buttons in the notes view and a notes icon on every reply move between them.
- Edits to a reply. An edit mode where typing changes the reply. Notes follow the edits, and each edit goes out as a small `diff` block with Claude's original wording on the minus side. Typing directly in the rendered view comes last.
- Selection that grows with each click. In the notes view, each click grows the selection one step instead of today's selection: up to the comma, up to the period, the sentence, then the paragraph or block. After the largest step the next click starts again from the smallest.

## Message box

- Slash command menu in the message box. The menu takes the session's skills from the transcript's `skill_listing` attachment, plus a short list of built-in commands that run without a picker: `/compact`, `/context`, `/clear`, `/rename <name>`, `/model <name>`. Commands that open a picker would open it in the terminal, so the menu leaves them out. `/clear` starts a new session ID, so the page would follow it to the new transcript.
- `@` file search in the message box. A server route lists the files in the session's folder, and the box offers them after `@` with fuzzy matching. The tmux paste carries `@path` unchanged.
- Resize the message box. A drag handle on its top edge sets its height, kept in the browser; a double click restores the default. Later it should resize any way you want, which depends on the decisions about its editor.
- Leave and expand around Send. The Leave button and the expand button (Ctrl+G) become siblings of Send on the right side of the message box, with no text beside Leave. Both stay hidden until the pointer reaches Send, then pop out around it, spread evenly between 330° and 60°, the way the sidebar row icons appear. They could become icons, with help text on hover.
- Speech to text. A microphone button in the message box that uses whatever the browser or the system offers at first, such as the dictation built into macOS.

## Page

- Tool activity. Show each tool call as one collapsed line with its result behind a click, without letting hundreds of calls bury the conversation.
- Weekly usage beside the context bar. Transcripts never record plan limits, but Claude Code passes them to the status line command: `rate_limits.seven_day.used_percentage` and `resets_at`, with `five_hour` beside them. A small status line script would save that JSON for the page. The figure updates only while a terminal session is active, so the page shows its age.
- Headless and tmux chats look different. The sidebar chat icon, the status beside the message box and the session header each show the mode. The planned choice before going headless became the `HEADLESS_CHAT` setting, off by default.
- Resize, hide or fold the sidebar. A drag handle sets its width, and a button and a key hide it, or fold it to a narrow strip. Both are kept in the browser.
- Refine the context bar colour. The bar uses a light blue, `--context` in `public/style.css`, so it stands apart from the darker blue border of the selected row. The exact shade is not settled.
- Decode task results. When a background task or agent finishes, Claude Code records a user message with origin `task-notification`, holding a `<task-notification>` block: task and tool use IDs, the output file, status, a summary such as `Agent "…" finished`, the result, and usage (tokens, tool uses, duration). The page shows that block as raw XML. It would read the fields instead and show one line, such as "Agent "Context file loading and multi-repo" finished · 6 tool uses · 168k tokens · 29 s", with the result behind a click and the IDs, output file and note left out.
- The terminal panel leaves the Terminal button in place. Opening the panel shifts the button today; it should stay where it is, inside the frame it sits in now. Opening the panel also hides the sidebar, and if you show the sidebar again, it stays shown.

## Sessions

- Search across all chats with Ctrl+K. A fuzzy search over every session, live and archived, matching prompts and replies as well as titles and folders. Moving through the results previews the matching part of each chat, and Enter opens the session at that spot. Transcripts grow to gigabytes, mostly tool output, so the server keeps an index of prompt and reply text only.
- Rename sessions. Double-clicking a chat's name in the sidebar, or its title at the top of the page, edits it in place. For a session open in a tmux pane, the page pastes `/rename <name>`. Otherwise the server appends the record Claude Code writes for a rename, `{"type":"custom-title","customTitle":"<name>","sessionId":"<id>"}`.
- Never lose a chat to Claude Code's cleanup. By default the server archives a session one day before Claude Code's `cleanupPeriodDays` limit would delete it, skipping open sessions. It checks when the service starts and then every hour, so a computer that was off for a while is covered before the first new session runs the cleanup. A full backup that copies each transcript as it grows is an optional extra.
- Compress archived chats, and show them as usual. Archived transcripts never change, so archiving can compress them with zstd and unarchiving puts back the plain file that `claude --resume` needs. Node's built-in `zlib` reads it, so the page opens a compressed chat like any other.
- claude project management
- Fancy tmux commands or workflows started from web like
  - Temporarily add another project (memories etc) to this project or session
  - memory management linking, unlinking with a toggle
- Fast compaction outside Claude Code. A compaction that keeps the chat, your prompts and Claude's replies, and drops every tool call and its result. It needs no model, so it can run offline. The first step is to find out how Claude Code's own compaction works.

## tmux

- Start a new chat in tmux from the page. Resuming a closed session in the companion's tmux server is done, and it replaced the headless SDK route as the default. Still to come: a New session button that starts a brand new Claude session in a chosen working folder the same way, and joins it through the paste route.
- The page drives tmux. The page lists tmux sessions and windows with the Claude session running in each, and can bring a window to the front, open, close or rename one. Answering approvals and questions is done through the terminal panel, which shows Claude's real screen, so the page does not need to read Claude Code's screen layout with `tmux capture-pane`.
- A faster terminal panel. Typing in the panel feels a little slower than in a terminal app, most visibly at the caret. First measure where the time goes: sending the key, tmux and Claude, and drawing. If drawing dominates, switch xterm.js to its GPU renderer, `@xterm/addon-webgl`, which draws on the GPU the way Ghostty does instead of with page elements.

## Install

- An install command. One command that writes the systemd or launchd service with the right paths filled in.
- macOS permissions of its own. Sessions in the companion's tmux server get their macOS privacy permissions through the service's `node`, so granting one there grants it to every node script. A small app bundle that launchd starts in place of `node` would give the companion its own identity, so its permissions cover only its own sessions.

## Beyond the page

- A VS Code extension. The companion inside VS Code. A bigger project: it may need the code split into modules, and a decision on whether it lives in this repo or in a repo of its own.
- A Markdown editor for VS Code. A sister project: a Markdown editor built around my editor preferences and features, as a VS Code extension.
- A Markdown editor app. A sister project: the same editor, with the same preferences and features, as an app of its own.
- A Markdown app for iOS. A sister project with the same notation principles, and the good features this project develops over time.
- A remote control app for iOS. Drives the companion from an iPhone, designed to work local to local: from the phone straight to the computer running the companion.
