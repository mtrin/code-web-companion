#!/bin/sh
# Claude Code's external editor (VISUAL, opened with Ctrl+G) in the sessions the page starts in the companion's tmux server.
#
# When the page has left a message in its tmux buffer, the message goes into the prompt file Claude Code passes, after
# any draft already there, and the editor closes at once. Claude Code then takes the message as typed text: a paste of
# a few lines or more would reach Claude wrapped in <pasted_content> tags. With no message waiting, your own editor opens.

# Claude Code passes the prompt file last, after any options for the editor.
for prompt; do :; done

tmux_web() {
  "$CODE_WEB_TMUX" -L "$CODE_WEB_SOCKET" "$@"
}

if [ -n "$CODE_WEB_BUFFER" ] && message=$(tmux_web show-buffer -b "$CODE_WEB_BUFFER" 2>/dev/null); then
  if [ -s "$prompt" ]; then
    printf '\n%s' "$message" >>"$prompt"
  else
    printf '%s' "$message" >"$prompt"
  fi
  tmux_web delete-buffer -b "$CODE_WEB_BUFFER"
  exit 0
fi

# Your editor as Claude Code would run it: the command split on spaces, without file name expansion.
set -f
exec ${CODE_WEB_EDITOR:-vi} "$@"
