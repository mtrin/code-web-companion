# code-web-companion

A local web companion for Claude Code in tmux. It shows every Claude Code session on your machine as a live, readable page, lets you put notes on any sentence of Claude's replies, and sends your messages straight into the tmux pane where Claude runs.

Everything stays on your machine. The server reads the transcripts Claude Code already writes under `~/.claude/projects`, listens on `localhost` only, and never talks to any outside service.

This is an early personal project. It runs on Linux, on Windows through WSL and on macOS. It reads Claude Code's own files, which are not a public interface, so a Claude Code update can change what it sees. It was last tested with Claude Code 2.1.331 on Linux and 2.1.332 on macOS.

What is planned next is in [ROADMAP.md](ROADMAP.md).

## What it does

### Read your sessions

The sidebar lists recent sessions with their titles and working folders. The filter above the list matches titles, or folders when what you type starts with `~` or `/`, such as `~/code`. A session opens as a live page: Claude's replies and your prompts are rendered as Markdown, with every line break in a prompt kept, and new entries appear as they land in the transcript. Each entry shows its date and time, without seconds, and the year when it is not this one. Slash command and shell output show as muted "Output" entries with terminal colour codes removed. A long entry rolls up behind its header, which gives its line count: Claude's replies and your own prompts start open, and output, events and prompts you did not write start rolled up. A background task or agent that finishes shows as one muted Task line, made from its summary and usage, such as `Agent "Check the pipelines" finished · 6 tool uses · 168k tokens · 29 s`, with its result, when there is one, behind a Result click. The task and tool use IDs and the output file, which Claude Code adds for Claude, are left out.

A long session opens at its last hundred or so entries, starting at one of your prompts, and scrolling up loads the ones before, as does the Earlier messages button at the top. Each entry arrives as rendered HTML; its Markdown source loads only when something needs it, such as copying the entry or taking notes on it. Your prompts carry their Markdown from the start. When you are scrolled away from the bottom, a round button above the message box takes you back down.

Drag the sidebar's right edge to set its width, and double-click the edge for the default 300 px. The button at the top of the sidebar folds it to a narrow strip with one chat icon per session, coloured by its chat state as the chat icons on the rows are, with the title on hover. Dragging the edge very narrow folds it too, and dragging the strip out unfolds it. The button at the left of the session header hides the sidebar and shows it again. The width and the choice are kept in the browser. On a narrow window the sidebar is not shown. The session header stays on one line: when space runs short, the working folder and then the title shorten, with the full text on hover.

The page also shows what a terminal session adds around the prompts:

- messages typed while Claude works ("You, mid-turn")
- slash commands run in the terminal ("You, command") with their output
- Claude's multiple-choice questions ("Claude, question") with your answers and notes ("You, answer")
- plans from plan mode ("Claude, plan") with the approval or feedback ("You, plan")
- the latest short progress note Claude writes between tool calls ("Claude, thinking"), in muted text, only while Claude works and until something follows it; Claude Code records these as thinking, and most other thinking is recorded without text, so it does not appear
- reports from subagents ("Task") and messages from your other Claude sessions ("Session"), one muted line each with the full text behind a click
- a dashed divider where the conversation was compacted, with the token counts before and after

Tool calls and subagent work are not shown. Every code block has a copy button, and a click anywhere on inline code, such as `npm run build`, copies it, with the copy buttons' icon as the pointer over it and a brief lighter grey behind it as it copies; inside a link the link wins, a click that ends a selection copies nothing, and while the notes view is open, clicks do what they do there. Hovering an entry shows a button that copies the whole entry as Markdown. Links to local files open in VS Code, through the WSL remote when the server runs in WSL.

A ```` ```mermaid ```` code block shows as its diagram, drawn by Mermaid on the server. So does a code block with no language whose first word names a common diagram type: `flowchart`, `graph`, `sequenceDiagram`, `classDiagram`, `stateDiagram`, `erDiagram`, `gantt`, `gitGraph`, `mindmap`, `quadrantChart`, `xychart`, `sankey`, `requirementDiagram`, a C4 type such as `C4Context`, `architecture` or `zenuml`. Types whose first word could start other text, such as `pie`, `timeline` or `journey`, need the `mermaid` label. A labelled diagram that cannot be drawn shows its source, with Mermaid's error in the caption; an unlabelled block that fails stays a code block. A diagram's copy button copies its source, and the notes view shows that source, at the diagram's height so the lines around it stay in place. Web links in a diagram open in a new tab, as links in the text do.

### See how full the context window is

A thin bar along the bottom of each sidebar row fills in proportion to the session's context use, turns amber at 80%, and gives the exact figure on hover. The session header shows the same figure as text, such as `279k / 1M, 28%`. The figure is the input of the latest Claude reply: `input_tokens` plus `cache_creation_input_tokens` plus `cache_read_input_tokens` from the transcript's `usage` record, which matches what `/context` reports to within a thousand tokens. It changes when a reply arrives, not while Claude writes. After a compaction the figure drops at once to an estimate, marked with `~` and a paler bar: the size Claude Code records for the compacted conversation (`postTokens`) plus what the system prompt, tools and memory add, taken as the smallest gap seen in the session between a compaction and the reply after it, or the first reply's figure. The next reply replaces the estimate with the real figure. The sidebar reads only the start and end of each transcript for this, so its estimate can be further off than the session header's, which reads the whole transcript. The transcript does not record the window size, so it comes from the `CONTEXT_WINDOW` setting.

### Put notes on any sentence of a reply

Ctrl+G (⌘G on a Mac), or the notes button by Send, turns the reply in view into a notes view where it stands, so you can answer it point by point instead of as a whole. At the bottom of the chat that is the last reply; scrolled up, it is the reply across the middle of the reading view. Ctrl+G again or the collapse button puts the normal reply back; Esc does not, because Esc stops Claude (see Chat from the page). The notes view lays the reply out as the reading view does, and the line in the middle of the screen stays where it is when you switch either way. Any other reply opens the same way from the notes icon beside its copy button. While the notes view is open, a click in another reply moves the view onto that reply, in place, and selects the clause you clicked, as a click in the notes view would; when the clicked text appears more than once in the reply, the view moves and selects nothing. A note being written blocks the move until it is saved or closed. Each reply keeps its own notes, and a reply with notes waiting keeps its notes icon lit. The title says which reply it is, "Last reply" or the date and time of an earlier one, with the prompt it answered, or the task it followed, on hover. The reply shows rendered by default, with aligned tables and coloured code blocks; the Rendered and Markdown buttons, or Ctrl+M (⌘M), switch to the Markdown source and back, and notes stay in place across the switch.

While the notes view is open, the message box is part of it rather than pinned to the bottom of the screen: it sits under the reply and its notes, past a thin rule, with no frame of its own, in the reply's font and width, and it follows the Rendered and Markdown switch for its type, though your own Markdown shows as typed. Its placeholder reads "Your message…", it grows with what you write instead of scrolling inside itself, and Send and the chat state stay on one line under it. The reply gets the whole screen, and on a long reply the arrow that leads to the bottom shows whenever the message box is below the screen and scrolls it into view. Closing the view puts the box back at the bottom.

A click selects the clause under the pointer, and each click on the selection grows it one step: the sentence; the paragraph; then each list item, list and quote around it, so a nested item steps out through its list to the parent item and the outer list. A clause ends at a comma, semicolon or colon, a spaced dash or hyphen, an arrow (`→`, `->`, `=>`), a bracket or a line break, and a bold lead-in at the start of a line, such as `**Claim.**`, is a clause of its own; separators inside inline code and links do not count. The click after the largest step starts again at the clause, and a step that would select the same text as the one before is skipped. In a table the steps are clause, sentence, cell, row and table, and a click on the padding or the `|` beside a cell counts as that cell; in a code block, line and whole block. Holding the button still for 0.4 s selects the word instead. Before you click, a faint dotted line under the pointer marks what the click would select. Ctrl+click (⌘-click on a Mac) on a link opens it and leaves the selection as it is. Dragging selects whole words, from the word where it starts to the word under the pointer. A selection opens a note box beside it, a small Markdown editor: Enter adds a line, Ctrl+Enter (⌘↩) saves, Esc closes. Saved notes are numbered, colour the text they quote, and appear in a list under the reply. A click on a note in the list or on its number in the text opens it again, with a Remove button, and the X at the right of each note in the list removes it straight away. The numbers run on across replies, in the order the message sends them.

Notes go out with your message. Send posts the notes first, each with its quote, then a `---` line, then the text of the message box:

```text
> It renders replies as Markdown, and it keeps prompts as typed. [1]

Too vague:
- say which parser
- say which records

> renders [2]

Say how.

---

Looks good overall.
```

Notes on earlier replies go under a header per reply, oldest first, and the notes end with a comment for Claude:

```text
Your reply on 3 Dec at 00:12, to "go":

> It keeps prompts as typed. [1]

Which prompts?

Your last reply:

> renders [2]

Say how.

<!-- For Claude:
Records are in your transcript, /home/you/.claude/projects/-home-you-code/1234abcd-5678-90ab-cdef-1234567890ab.jsonl. Read it only for a reply that is no longer in your context.
Your reply on 3 Dec at 00:12 answers the first of 2 times I wrote "go".
[1] is in record fe27e898, the second of 2 times in that record.
-->
```

Claude reads the quotes. While a reply is in its context they match its own words, and after compaction they still say what it wrote. The header names an earlier reply by its time and by the prompt it answered, in as many of the prompt's first words as it takes to tell it from your other prompts. A reply to a finished task is named by the task's summary instead, such as `after Background command "Build the image" completed (exit code 0)`. The time is for you: the transcript records it, but in a Claude Code 2.1.332 session Claude saw no message times, and the docs mention none.

What only Claude needs goes in the HTML comment at the end of the notes:

- Where the transcript is, and to read it only for a reply that is no longer in Claude's context. Claude can also find it with its own tools, because Claude Code gives its shell the session ID in `CLAUDE_CODE_SESSION_ID` and keeps transcripts at `~/.claude/projects/<project>/<session-id>.jsonl`.
- For each quote from an earlier reply, the first 8 characters of the ID of the transcript record that holds it. A reply is often several records, one per block of text between tool calls, so Claude goes straight to the right one.
- Which time a quote appears, when it appears more than once: within its record for an earlier reply, within the reply for the last one.
- Which time you wrote a prompt, when you wrote the same words more than once.

In your prompt on the page, that comment folds into a faint `for Claude` label: a click shows it, and another hides it. Only the page's own comment folds. An HTML comment you write yourself shows as typed and reaches Claude as written, as it did in a Claude Code 2.1.332 session, and the copy button copies the whole message, comment included.

Notes are kept in the browser per session, for each reply with the reply's text as it was when you noted it and where each of its records starts in that text, until they are sent; sending clears the notes on every reply of the session. Notes kept by an earlier version of the page, on what was then the last reply, carry over. If Claude adds text to a reply after you noted it, a Newer reply button loads the reply as it stands now; when the reply has notes it asks for a second click, because loading drops them.

### Edit a reply, or write over it

The Annotate and Edit buttons in the notes view's bar choose what a click in the reply does. Annotate is the notes view as described above. In Edit the reply stays where it is and becomes a draft of your next message: a click places the cursor, and you type in it in Rendered or Markdown, with undo and redo. The transcript keeps the reply as Claude wrote it. In Rendered, tables, code blocks and diagrams are drawn as finished blocks, so you edit them in Markdown. Text you write after the reply is your message, so in Edit the message box hides, and what you had typed in it moves to the end of the reply when you switch. Notes follow your edits: their highlights move with the text, and a note whose text you delete goes. Closing the view ends Edit, so the next Ctrl+G opens in Annotate; your edits stay.

Edit has two buttons of its own, joined as a pair. The ± button, Diff, is on by default: Send then sends what you changed, not the whole reply. Off, the page goes as it stands, as your message. The clear button empties the page so you can write a new message there, and turns Diff off, since a diff against an empty page says only that everything went; undo brings the text back and leaves Diff off. Before Claude has replied in a session, Edit is a blank page that stands for the message box: it opens with what the box holds, what you type or paste there goes into the box, and Diff is greyed out, with no reply to compare. There the notes view opens in Edit, with the cursor on the page, a lighter sheet that fills the screen down to the Send row.

With Diff on, text you add before Claude's first line or after its last, replacing nothing, is your own words and goes as plain text, before or after the edits. The edits go in one block per reply, in git's word-diff style: `[-Claude's words-]` and `{+yours+}`, each change shown in the sentence it sits in, with `…` where the line goes on, and a whole line added or removed shown with the lines of text around it. The diff comes from [jsdiff](https://github.com/kpdecker/jsdiff): lines first, leaving out blank lines, which only separate Markdown blocks, then words within each changed line. Changes in spacing alone, such as a table cell's padding, are left out. Notes on an edited reply quote your draft.

````text
I edited your last reply. [-…-] is your wording and {+…+} is mine:

```word-diff
… A drag that ends outside the window can leave listeners attached, so the cleanup must be tested, {+in rendered mode too, +}not assumed. …
```

Then run the tests.
````

In your prompt on the page, a ```` ```word-diff ```` block shows Claude's words struck out in red and yours in green, with its lines wrapped; its copy button copies the marks too. Edits are kept in the browser with the notes, as a draft beside the reply's own text, until they are sent, and sending puts the reply back to Claude's text. While the view is closed, the chip by Send counts edited replies beside notes. A Newer reply asks for a second click when the reply has edits, as it does for notes. If the Rendered look cannot draw a draft, the reply opens as Markdown with a message saying so.

### Chat from the page

Every session that is not archived has a Markdown message box at the bottom of the page. A click on it, or the chat icon on a sidebar row, joins the session. The same chat icon, or the Leave icon by Send, leaves it; when leaving closes Claude, both ask for a second click first, the way permanent delete does, and a quick double click counts. Leave and the notes button stay hidden until the pointer reaches Send, then pop out around it: Leave to its left, level with its bottom edge, and the notes button above it, flush with its right edge. Out of the chat there is no Send, and the notes button takes its place; on a touch screen, with no pointer to hover, both always show. Ctrl+Enter sends. While Claude works, the Stop button by Send interrupts it, and so does Esc anywhere in the page, unless that Esc closes a note box, a selection or a rename first; in the terminal panel Esc goes to Claude itself. Stopped in a terminal before it replies, Claude Code puts your prompt back in its input box and writes nothing more, and the page follows: the prompt leaves the page and returns to the message box, ahead of anything you typed since, as it was sent (notes included, as text), and Ctrl+C empties Claude's box so the next message does not land on top of it. Stopped once it has started replying, the prompt and the partial reply stay. The server keeps the taken-back prompt in memory, so if it restarts before you send again, the prompt shows again. The page's hints name the keys for your system, such as ⌘↩ and ⌘G on a Mac. Drafts are kept in the browser per session, so switching sessions or reloading loses nothing.

Joining picks one of these routes:

1. **A session open in a terminal inside tmux stays owned by that terminal.** The page pastes each message into its tmux pane and presses Enter. It finds the pane through the `tmux` field Claude Code writes to `~/.claude/sessions/<pid>.json`, and checks that the pane still runs that Claude process before typing. That field does not say which tmux server the pane is on, so the page looks for the Claude process among the companion's own tmux panes first and otherwise uses your default tmux server. Approvals, questions and pickers stay in the terminal, and sending is refused while the terminal waits for an answer. Leaving only disconnects the page: you opened the session there, so you close it there.
2. **A session that is not open anywhere is resumed in the companion's own tmux server,** described below. The page runs `claude --resume <id>` there as the only process of a tmux session named `cc-` plus the first 8 characters of the session ID, waits until Claude Code lists it as open, and then sends messages through Claude Code's external editor, described below. A copy button next to the Terminal button in the session header copies the command that attaches a terminal to it, such as `tmux -L code-web attach -t cc-1234abcd`; hovering it shows the command.
3. **With `HEADLESS_CHAT=1`, a session that is not open anywhere is resumed headless** instead, through the Claude Agent SDK. Replies stream into a draft area while Claude writes them. Requests that need a person show as cards with Allow and Deny, and questions show their options as a form. Leaving ends the process once any running turn finishes, so `claude --resume <id>` in a terminal continues cleanly.

A session open in a terminal outside tmux cannot be joined. Exit it there and join again, and it reopens in the companion's tmux server.

In the sessions the page starts, messages go in through Claude Code's external editor, not as a paste. Claude Code wraps a paste of more than three lines, or of one long line, in `<pasted_content>` tags and tells Claude the text came from somewhere else; text from its editor arrives as typed, like your own words. So the page starts Claude with `VISUAL` set to `src/chat/page-editor.sh`. To send, it leaves the message in a tmux buffer and presses Ctrl+G: the helper adds the message to the prompt, on a new line after any draft already there, and closes, and the page presses Enter. With no message waiting, Ctrl+G opens your own editor, `VISUAL` or else `EDITOR` from your login shell, so Ctrl+G in an attached terminal or the terminal panel works as before. If Claude Code does not open the editor within 5 seconds, nothing is sent and the page says so. Sessions in your own tmux, and sessions started without the helper, such as by an older companion, still get the paste. Claude Code splits its editor command on spaces, so a clone in a folder whose path has a space also falls back to the paste.

Each session has one Claude Code process at a time, because two processes on one session do not see each other's turns and fork the transcript. The page never starts a second process next to a terminal, and a headless chat leaves by itself when the session is opened in a terminal.

The Claude processes the page starts, in its tmux server or headless, get the environment of your login shell, started from your home folder the way tmux starts one, so `PATH` and tool versions match a terminal. `CLAUDE_WRAPPER` can put a command in front of Claude Code, such as a sandbox. On macOS the helper described under [The companion's tmux server](#the-companions-tmux-server) comes first, then the wrapper, then Claude; `CLAUDE_LAUNCHER` replaces the helper or turns it off.

### Start a new session

The plus button at the top of the sidebar opens an empty session with a folder field and the message box. The folder field offers the working folders of your recent sessions, newest first, and starts with the folder you used last; any other folder works too, written as a full path or starting with `~/`. Claude Code starts when you send the first message, because it writes no transcript for a session until something happens in it. The page then runs plain `claude` in that folder, with no flags, in the companion's tmux server, the same way it resumes a session. Claude Code picks the session ID itself, and the page reads it from Claude Code's entry for the new tmux pane in `~/.claude/sessions`, renames the tmux session to `cc-` plus the first 8 characters of the ID, and sends your message through Claude Code's editor. Once the transcript appears, usually within a few seconds, the page moves to the new session, which is joined from the start. If Claude fails to start or does not take the message, the page shows Claude's last screen, closes it, and keeps your message for another try.

### Rename a session

Double-click a session's title in the sidebar, or the title at the top of the page, to edit it in place. Enter or clicking elsewhere renames, Esc cancels. When Claude runs the session in a tmux pane, the companion's or your own, the page types `/rename <name>` into it, as you would. It refuses while Claude is working or waiting for an answer, so the command never lands in the middle of a turn. When no Claude runs it, the server writes what `/rename` writes: a `custom-title` and an `agent-name` record at the end of the transcript, and `custom-title.json` in the session's sidecar folder, so `claude --resume` shows the new name. A session open in a terminal outside tmux is renamed there, and an archived session is unarchived first.

### The companion's tmux server

The page keeps the sessions it starts in a tmux server of its own, on the socket `code-web` (`tmux -L code-web`), with its own configuration in `src/tmux-web/tmux.conf`; your `~/.tmux.conf` is not read. That configuration turns on focus events, which Claude Code asks for, keeps window names, and keeps the last screen of a Claude that fails to start so the page can show the error. This part of the code, `src/tmux-web/`, knows nothing about Claude: it starts sessions, lists panes and streams a pane to the page.

Claude keeps running there until you leave the chat, or until it exits some other way, such as `/exit` typed in the terminal panel or an attached terminal. The sidebar marks those sessions as open, as it does for any terminal. Leaving closes it: after the second click, the page presses Ctrl+C, which clears anything left in Claude's input, and sends `/exit`. If Claude is in the middle of a turn, it finishes the turn first. If it waits for an answer, leaving is refused until you answer. Closing ends any background shell Claude started, as `/exit` in a terminal does, and joining again resumes the session from its transcript. The server keeps running when the companion restarts. The page links to every Claude running there when it starts and every minute after, so those sessions show as joined, and can be left, without a click on join first.

On macOS, privacy permissions follow the app a process traces back to. Left alone, for Claude sessions in this server, and every tool they run, that would be the service's `node`, not your terminal app: requests for Files and Folders, Automation, Accessibility, Screen Recording or App Management would be made in the name of "node", macOS would name "node" when it blocks one, and a permission granted to `node` applies to every node script on the Mac. So the companion starts Claude, here and headless, through a small helper, `native/disclaim`, that makes Claude answer for itself. Those requests are then made in the name of Claude Code, which macOS knows by Anthropic's signature as `com.anthropic.claude-code`, and they cover the tools Claude runs too. Grant what it needs once, in System Settings under Privacy & Security, or when macOS asks. The permissions you gave your terminal still do not apply to these sessions, and a session started before the helper keeps `node` until Claude restarts. Claude Code's signature names only that identifier and Anthropic's team, so a grant should carry over to new Claude Code versions; that has not yet been seen across an update. `npm ci` and `npm run build` build the helper when the Xcode command line tools are installed; without it, the companion starts Claude as before, and its log says so. The helper uses a private macOS call, `responsibility_spawnattrs_setdisclaim`.

For sessions in this server, a Terminal button in the session header opens Claude's real screen in a panel beside the chat, under the header, fed by tmux control mode (`tmux -C`). The header spans both, so opening the panel leaves its buttons where they are. Opening the panel hides the sidebar to make room, and closing it brings back what was there before, so a sidebar you hid yourself stays hidden. If you show the sidebar while the panel is open, it stays shown, and moving to another session shows it too. A sidebar folded to its strip stays folded. On a narrow window the panel takes the whole frame. Keys typed there go to Claude, Escape included, and the page's own shortcuts do not fire, so the notes view and the terminal stay apart. Approvals, questions and pickers are answered there. The panel opens by itself, with the keyboard in it, when Claude starts waiting for an answer, and the page never moves the keyboard out of it.

The panel and any terminal attached to the same session share one tmux window. As in tmux, the viewer used last sets its size: opening the panel or typing in it gives the window the panel's size, and typing in an attached terminal gives it that terminal's size. tmux does not count keys sent through control mode, so the panel claims the size itself with `switch-client` when you type in it. The panel always draws at the window's real size, which tmux reports to it, because the stream it gets is raw terminal output that only lines up at that size. While a smaller terminal holds the size, the panel shows empty space below.

### Archive and delete

Hovering a session in the sidebar shows archive and delete buttons. Archiving moves the transcript and its sidecar folder into `~/.claude/archive`, one folder per session named `<archive time in ms>-<session id>`, with a `restore.json` that records where each file came from. It refuses sessions that are open. The toast offers Undo for a few seconds, and the Archived tab lists archived sessions, which can still be read and can be unarchived. Unarchiving never overwrites a transcript that already exists.

Delete removes a session for good, with no undo. The first click turns the button into a red warning, and a second click at least half a second later deletes. It refuses sessions that are open or joined. When `CITE_ROOTS` is set, it also refuses sessions whose 8-character ID prefix appears in those files, so links to a session from your notes keep working.

Claude Code itself deletes transcripts that have been inactive for longer than `cleanupPeriodDays` in `~/.claude/settings.json`, 30 days by default. Raise it, or archive what you want to keep, before that happens.

## Install

You need:

- Linux, Windows with WSL, or macOS
- Node.js 26 or newer
- Claude Code
- tmux, which runs every chat the page starts and carries messages into terminal sessions; tested with tmux 3.8
- VS Code, optional, to open local file links

```sh
git clone https://github.com/mtrin/code-web-companion.git
cd code-web-companion
npm ci
npm start
```

Then open <http://localhost:7878>. Under WSL, the Windows browser reaches it at the same address.

### macOS

Install Node.js and tmux with Homebrew, then follow the same steps:

```sh
brew install node tmux
```

The Xcode command line tools, from `xcode-select --install`, let `npm ci` build the helper that gives the Claude sessions the page starts their own macOS privacy permissions instead of `node`'s; see [The companion's tmux server](#the-companions-tmux-server). They are optional.

On Linux the server finds running Claude Code processes through `/proc`; macOS has no `/proc`, so there it reads the same facts from `ps`. On macOS 15 with Claude Code 2.1.332, sessions open in a terminal show as open in the sidebar, and every chat route and archive work. If a session open in a terminal ever shows as closed, do not join it: joining would start a second Claude process on it and fork its transcript.

### Run it as a service

On Linux and WSL a systemd user service keeps it running. Copy `code-web-companion.service` into `~/.config/systemd/user/`, set `WorkingDirectory` to your clone and `ExecStart` to the output of `command -v node` followed by `src/server.ts`, and add an `Environment=` line for each setting you change. Then:

```sh
systemctl --user daemon-reload
systemctl --user enable --now code-web-companion
loginctl enable-linger "$USER"
```

The last line starts the service at boot without a login. Logs come from `journalctl --user -u code-web-companion`. The unit sets `KillMode=process`, so a restart stops only the server and the companion's tmux server keeps its Claude sessions; without it systemd stops every process the service started. This has not been tested on Linux yet.

On macOS a launchd agent keeps it running. Copy `com.mtrin.code-web-companion.plist` into `~/Library/LaunchAgents/`, and in it set the first `ProgramArguments` entry to the output of `command -v node`, `WorkingDirectory` to your clone, and both log paths to your home folder, because launchd does not expand `~` or `$HOME`. Add an `EnvironmentVariables` dictionary for the settings you change. Then:

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.mtrin.code-web-companion.plist
```

The agent starts at once and at every login, runs while you are logged in, and launchd starts it again if it stops. After pulling an update, `launchctl kickstart -k gui/$(id -u)/com.mtrin.code-web-companion` restarts it. After editing the plist, `launchctl bootout gui/$(id -u)/com.mtrin.code-web-companion` and then the `bootstrap` line above load the new version. Logs go to `~/Library/Logs/code-web-companion.log`, which the Console app also shows. `ProcessType` is `Interactive` because launchd puts light CPU and disk limits on agents without it, and the chats the page starts run as children of the server. The companion's tmux server outlives the agent: in a test on macOS 15, a tmux server started by a launchd job kept running through both `kickstart -k` and `bootout`, and the restarted job reached it again.

Besides crashes, the log records each chat error and each refused or failed send, Stop, archive, unarchive and delete, one line each with the session ID.

## Settings

All settings are environment variables.

| Variable           | Default                                                             | Meaning                                                                                              |
| ------------------ | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `PORT`             | `7878`                                                              | Listen port                                                                                          |
| `HOST`             | `127.0.0.1`                                                         | Listen address; the server only answers requests for `localhost`                                     |
| `PROJECTS_DIR`     | `~/.claude/projects`                                                | Transcript root                                                                                      |
| `ARCHIVE_DIR`      | `~/.claude/archive`                                                 | Where archived sessions go                                                                           |
| `SESSION_REGISTRY` | `~/.claude/sessions`                                                | Claude Code's list of running sessions                                                               |
| `CLAUDE_BIN`       | `~/.local/bin/claude` if present, else `claude` on `PATH`           | Claude Code executable for the chats the page starts                                                 |
| `CLAUDE_LAUNCHER`  | `native/disclaim` on macOS when it is built, else none              | Command put first, before `CLAUDE_WRAPPER`; `none` turns off the macOS helper                        |
| `CLAUDE_WRAPPER`   | none                                                                | Command and arguments put in front of Claude Code for the chats the page starts, such as a sandbox   |
| `TMUX_BIN`         | `tmux` from Homebrew or `/usr/local/bin` if present, else on `PATH` | tmux for terminal chats and the companion's tmux server                                              |
| `TMUX_SOCKET`      | `code-web`                                                          | Socket name of the companion's tmux server, as in `tmux -L code-web`                                 |
| `HEADLESS_CHAT`    | off                                                                 | `1` resumes closed sessions headless through the Agent SDK instead of in the companion's tmux server |
| `CITE_ROOTS`       | none                                                                | Colon-separated files and folders searched before a delete                                           |
| `WSL_DISTRO`       | `WSL_DISTRO_NAME`                                                   | Distro name in VS Code links; empty outside WSL                                                      |
| `HOST_HOME`        | `$HOME`                                                             | Shown as `~` in folder names                                                                         |
| `SESSION_LIMIT`    | `80`                                                                | Most recent sessions listed                                                                          |
| `POLL_MS`          | `750`                                                               | How often an open session checks for new lines                                                       |
| `CHAT_IDLE_MS`     | `600000`                                                            | Idle time before an unwatched joined session is left                                                 |
| `CONTEXT_WINDOW`   | `1000000`                                                           | Context window size the bars are measured against                                                    |
| `LOG_FILE`         | see [Logs](#logs)                                                   | The companion's event log                                                                            |

## Logs

The companion writes one line per event to its own log, `~/.local/state/code-web-companion/events.log` on Linux (under `XDG_STATE_HOME` when that is set) and `~/Library/Logs/code-web-companion/events.log` on macOS, or the file `LOG_FILE` names: the server starting and stopping, the page opening and closing a session, chats joining and ending with the reason, the terminal panel's stream opening, being refused or ending, with the reason, typing or resizing that tmux refused, each join the page asks for, each message it sends, by length and never its text, and each request turned away by the host, origin or token check, at most 30 a minute. The page reports what only it sees: loading, coming back to its tab after 10 minutes or more away, taking the companion's new token, any request that failed with its status and error, a lost connection and its return, terminal retries and giving up, and earlier entries or Markdown that did not load. When the log passes 1 MB it moves to `events.log.1`, replacing the one before, so it never holds more than about 2 MB. `tail -f` on it shows events as they happen. Errors also go to the service's own output, as before: `journalctl` on Linux, and the launchd log file on macOS.

## Safety

Every request must name `localhost`, `127.0.0.1` or `[::1]` as its host, which blocks DNS rebinding. Requests that change anything also need an `Origin` header for the same host and the `x-viewer-token` header, a random token the page fetches at load. Other web pages cannot read that token or pass the origin check. The companion makes a new token each time it starts, so a page left open across a restart or a reboot is refused once: it fetches the new token and sends the request again, with no reload. It also checks for a new token when its live connection comes back, and when you return to its tab after 10 minutes or more away. A request that still fails shows why.

The terminal panel can send any key to Claude, including its `!` shell commands, so the page carries the same trust as your terminal. Its input and size routes need the same origin and token checks as every other change. The companion's tmux socket lives in `/tmp/tmux-<uid>/`, which only your user can open. Keep `HOST` at `127.0.0.1`: the page is meant for this machine only.

Diagrams are drawn on the server, as SVG with no script or style element, at Mermaid's `strict` security level: labels show HTML as written, links go only to `http`, `https`, `mailto` and relative addresses, click callbacks are off, and the text of a diagram cannot change that level.

Your login shell's variables, tokens included, reach a session the page starts through the environment of the tmux command that starts it, which only your user can read. That command's arguments, which every account on the machine can read in a process listing such as `ps`, carry only the variable names. A tmux server started by version 0.5.2 or earlier keeps the values in its process listing until its last session ends.

## Development

`npm run dev` restarts on file changes, and `npm run check` runs the TypeScript check. Use another port, such as `PORT=7880`, next to a running service. `npm ci` also bundles CodeMirror, jsdiff and xterm.js into `public/vendor` through the `prepare` script, and on macOS builds `native/disclaim`; after changing a file in `web/` or `native/`, run `npm run build`. Code block languages load from `public/vendor/chunks` only when a reply uses them. Mermaid is a runtime dependency rather than a bundle: the server draws diagrams with it, loading each diagram type the first time a reply uses it, so the page loads no diagram code.

The sidebar footer shows the version that is running: the `version` from `package.json`, with `+N` when the clone is N commits past the `v<version>` tag, the git commit and its date, and "local changes" when the clone has uncommitted edits to tracked files. The server reads them once at startup, so after pulling an update the footer changes only when the service restarts. Hovering it gives the full details, and `/api/version` returns them as JSON. A pull request that adds a feature raises the minor version in `package.json` and `package-lock.json`, and one that only fixes raises the patch version; after the merge, the merge commit gets the matching `v<version>` tag.

The server is Node running TypeScript directly through type stripping, so the code avoids syntax that needs compiling, such as enums and constructor parameter properties. The live channel is Server-Sent Events at `/api/sessions/:id/events`, carrying transcript entries and chat status. Its first message holds the last page of entries; `/api/sessions/:id/entries?before=<seq>` returns the page before an entry, and `/api/sessions/:id/markdown?ids=<id>,<id>` the Markdown of entries that came without it. Changes go through POST routes under `/api/sessions/:id/`, a new session starts at `/api/sessions/new` with the folders from `/api/folders` on offer, and the page reports its own events to `/api/log`. The terminal panel has its own Server-Sent Events stream at `/api/tmux/:name/stream`, carrying the screen and then the pane's output as base64 bytes, and POST routes at `/api/tmux/:name/input` and `/api/tmux/:name/size`; they accept only sessions on the companion's tmux server. The Agent SDK is pinned to a release that matches a recent Claude Code.

| Path                                 | Role                                                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `src/transcript/parse.ts`            | Turns transcript records into entries                                                                                      |
| `src/transcript/reader.ts`           | Reads complete JSON lines from a byte offset                                                                               |
| `src/transcript/follower.ts`         | Follows one transcript and pushes new entries; takes off a prompt Claude hands back on Stop                                |
| `src/transcript/branches.ts`         | Hides cancelled and rewound messages by following the active parent chain                                                  |
| `src/transcript/sessions.ts`         | Lists live and archived sessions with titles and working folders                                                           |
| `src/transcript/open.ts`             | Reads `~/.claude/sessions` to mark sessions open in a terminal                                                             |
| `src/render/markdown.ts`             | Markdown to HTML, code blocks, word-diff blocks, Mermaid diagrams, link rewriting                                          |
| `src/render/plain.ts`                | "Output" entries and compaction dividers shown as plain text                                                               |
| `src/chat/launch.ts`                 | Login shell environment, the server's own environment without Claude variables, and the wrapped process launch             |
| `src/chat/host.ts`                   | Headless chat (`HEADLESS_CHAT=1`): messages, streamed draft, permission requests, leave                                    |
| `src/chat/terminal.ts`               | Terminal chat: sends messages to the session's tmux pane, through Claude Code's editor or as a paste; mirrors its state    |
| `src/chat/page-editor.sh`            | Claude Code's editor in sessions the page starts: adds the page's message to the prompt, or opens your own editor          |
| `src/chat/registry.ts`               | Picks the route on join, resumes or starts sessions in the companion's tmux server, renames, subscribers, the idle sweep   |
| `src/tmux-web/server.ts`             | The companion's tmux server: starts sessions, lists panes, hands out control clients                                       |
| `src/tmux-web/control.ts`            | tmux control mode client: a pane's output as bytes, typed input, size and the current screen                               |
| `src/tmux-web/routes.ts`             | Terminal routes under `/api/tmux/:name/`: the output stream, input and size                                                |
| `src/tmux-web/run.ts`                | Runs one tmux command on a chosen server                                                                                   |
| `src/tmux-web/tmux.conf`             | Configuration of the companion's tmux server                                                                               |
| `src/processes.ts`                   | Process names and parents, from `/proc` on Linux and `ps` elsewhere                                                        |
| `src/archive.ts`                     | Archive and unarchive                                                                                                      |
| `src/delete.ts`                      | Permanent delete with the citation and location checks                                                                     |
| `src/rename.ts`                      | Renames a session no Claude runs, writing the records `/rename` writes                                                     |
| `src/security.ts`                    | Host, origin and token checks                                                                                              |
| `src/version.ts`                     | The running version: package version, commits past its tag, git commit and date, uncommitted changes                       |
| `src/log.ts`                         | The event log, capped at two files of 1 MB                                                                                 |
| `src/app.ts`                         | HTTP routes                                                                                                                |
| `public/`                            | Browser page, plain JavaScript and CSS with no build step                                                                  |
| `public/prompt.js`                   | Markdown editors: the message box and the note box                                                                         |
| `public/annotate.js`                 | The notes view: click steps and their preview, notes and edits per reply, the message they make, mode and look switches    |
| `public/edits.js`                    | Your edits to a reply as Claude reads them: word-diff marks, each change in its sentence, your own words apart             |
| `public/layout.js`                   | The sidebar: width, folded strip, hidden, and the room the terminal panel makes                                            |
| `public/keys.js`                     | Shortcut hints for the platform: ⌘ on a Mac, Ctrl elsewhere                                                                |
| `public/preview.js`                  | Rendered view of the reply over the same Markdown text                                                                     |
| `public/terminal.js`                 | The terminal panel: xterm.js fed by the output stream, typing sent back                                                    |
| `web/codemirror.js`                  | CodeMirror modules both editors use, bundled by `npm run build`                                                            |
| `web/diff.js`                        | jsdiff, which edits.js uses, bundled by `npm run build`                                                                    |
| `web/xterm.js`, `web/xterm.css`      | xterm.js and its stylesheet, bundled by `npm run build`                                                                    |
| `native/disclaim.c`                  | macOS helper that starts Claude so it answers for its own privacy permissions, not `node`                                  |
| `native/build.sh`                    | Builds the helper on macOS when the Xcode command line tools are there; skipped elsewhere                                  |
| `code-web-companion.service`         | Example systemd user unit                                                                                                  |
| `com.mtrin.code-web-companion.plist` | Example launchd agent for macOS                                                                                            |

## License

MIT
