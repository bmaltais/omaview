# shellcheck shell=bash disable=SC2154
# Helpers shared by measure-capture and screenshots: a nested session (scripts/taskview-dev) with foot windows spread over
# workspaces 1-3, one of them minimized. Source it; it needs $dev (the path of taskview-dev) and WINDOWS (windows per workspace).

click_strip() { # INDEX (1-based): the centre of that entry of the open overlay
  local pos
  pos=$("$dev" layout | jq -r --argjson i "$1" '.strip[$i - 1] | "\(.x + .width / 2 | floor) \(.y + .height / 2 | floor)"')
  # shellcheck disable=SC2086
  "$dev" click $pos >/dev/null
}

show_workspace() { # INDEX (1-based): with the keys (the session's pointer moves are not reliable enough to hover with)
  local i
  [[ $("$dev" state | jq -r .zone) == strip ]] || "$dev" key Tab >/dev/null
  "$dev" key Home >/dev/null
  for ((i = 1; i < $1; i++)); do "$dev" key Right >/dev/null; done
}

open_view() { "$dev" toggle >/dev/null; sleep 1.5; }

windows_on() { # NAME: WINDOWS foot windows on the workspace now shown, titled NAME-1, NAME-2 ...
  local i
  for ((i = 1; i <= ${WINDOWS:-3}; i++)); do
    timeout 30 "$dev" run foot -a foot -T "$1-$i" bash -c "echo $1-$i; ls /usr/share | head -40; sleep 900" >/dev/null
    sleep 1
  done
}

# A fresh session: WINDOWS windows on workspace 1, 2 and 3 (the strip's own click moves between them), the first window of
# workspace 2 minimized with Omarchy's command (which tags where it came from), and the monitor left on workspace 2.
build_scene() {
  "$dev" down >/dev/null 2>&1
  "$dev" up | tail -1 || return 1
  windows_on ws1
  local ws
  for ws in 2 3; do
    open_view; click_strip "$ws"; sleep 1.5
    windows_on "ws$ws"
  done
  ( eval "$("$dev" env)"
    addr=$(hyprctl -j clients | jq -r '[.[] | select(.title == "ws2-1")][0].address')
    omarchy-hyprland-window-minimize "$addr" >/dev/null 2>&1
    sleep 3 )
}
