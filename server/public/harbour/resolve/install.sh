#!/bin/bash
# Installs the Harbour Edit script into DaVinci Resolve (website and Mac App Store versions). No admin password needed.
U="https://valorant-tournaments.onrender.com/harbour/resolve/harbour-edit.lua"
TMP="$(mktemp)"; curl -fsSL -o "$TMP" "$U" || { echo "Download failed - check your internet connection."; exit 1; }
bases=("$HOME/Library/Application Support/Blackmagic Design/DaVinci Resolve")
# Mac App Store builds are sandboxed and read scripts from their own container
for c in "$HOME"/Library/Containers/*; do
  case "$(basename "$c" | tr 'A-Z' 'a-z')" in *blackmagic*|*davinci*|*resolve*) bases+=("$c/Data/Library/Application Support/Blackmagic Design/DaVinci Resolve");; esac
done
echo "Resolve apps found:"; ls -d /Applications/DaVinci* /Applications/*/DaVinci*.app 2>/dev/null | sed 's/^/  /' || echo "  (none in /Applications)"
for b in "${bases[@]}"; do
  for cat in Utility Edit; do
    d="$b/Fusion/Scripts/$cat"; mkdir -p "$d" && cp "$TMP" "$d/harbour-edit.lua" && echo "Installed: $d"
  done
done
rm -f "$TMP"
echo; echo "Now QUIT Resolve fully (Cmd+Q) and open it again, then: Workspace > Scripts > harbour-edit"
