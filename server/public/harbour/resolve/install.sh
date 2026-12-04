#!/bin/bash
# Installs the Harbour Edit script into DaVinci Resolve (website and Mac App Store versions). No admin password needed.
U="https://valorant-tournaments.onrender.com/harbour/resolve/harbour-edit.lua"
n=0
for d in "$HOME/Library/Application Support/Blackmagic Design/DaVinci Resolve" \
         "$HOME"/Library/Containers/com.blackmagic-design.DaVinci*/Data/Library/Application\ Support/Blackmagic\ Design/DaVinci\ Resolve; do
  case "$d" in *\**) continue;; esac
  mkdir -p "$d/Fusion/Scripts/Utility" && curl -fsSL -o "$d/Fusion/Scripts/Utility/harbour-edit.lua" "$U" && n=$((n+1))
done
if [ "$n" -gt 0 ]; then echo "Installed. Restart DaVinci Resolve, then: Workspace > Scripts > Utility > harbour-edit"; else echo "Install failed - check your internet connection."; fi
