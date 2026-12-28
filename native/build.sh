#!/bin/sh
# Builds the macOS helper that lets Claude answer for its own privacy checks.
# Elsewhere, or without the Xcode command line tools, it skips the helper and the companion starts Claude directly.
dir=$(dirname "$0")

[ "$(uname)" = Darwin ] || exit 0

if ! xcode-select -p >/dev/null 2>&1; then
  echo "native: no Xcode command line tools, so the disclaim helper is not built (see README, macOS permissions)"
  exit 0
fi

clang -O2 -Wall -o "$dir/disclaim" "$dir/disclaim.c" ||
  echo "native: the disclaim helper failed to build, so Claude starts without it"
