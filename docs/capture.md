# Window pictures: what was measured

Task View takes a picture of each tile's window with Quickshell's `ScreencopyView` (`hyprland_toplevel_export_v1`), one frame
and then a still, only for the tiles in the grid. This note records whether that works for windows the compositor is not
showing, and what the plugin does when it does not.

## Measurement (2026-12-22)

`scripts/measure-capture`, in the devkit's nested session: Hyprland 0.57.2 nested in the owner's Hyprland, Quickshell 0.3.2,
Omarchy 4.6.0, 1280x800, host GPU NVIDIA RTX 3090. Windows are `foot` terminals (3 or 8 per workspace on workspaces 1-3), the
monitor on workspace 2, one window of workspace 2 minimized with Omarchy's `omarchy-hyprland-window-minimize` (so it sits on
`special:minimized` with the tag `omarchy-minimized-from-2`). Each workspace's windows were then shown in turn and `dev layout`
polled for each tile's `picture` state until none was `waiting`.

| Windows shown | Result |
|---|---|
| the workspace the monitor is on | picture, first poll (about 100 ms after the keypress) |
| a workspace that is not shown (1 and 3 while on 2) | picture, first poll |
| a minimized window (`special:minimized`), shown under the workspace it came from | picture, first poll |
| 24 windows (8 per workspace), all three workspaces in turn | every tile a picture; `waiting` never seen |

Looked at, not only counted: the pictures of the hidden and the minimized windows show the right contents (their own
terminal text), at the window's own aspect, in `docs/screenshots/dark-grid.png` and `dark-other.png`.
No frame error was logged (`dev errors: 0`).

**Decision.** Every tile in the grid asks for a picture, whichever workspace it is on, minimized or not. There is no special
case for hidden windows. Memory stays bounded because only the grid's tiles capture: showing another workspace replaces the
tiles, and a tile's capture source is released with it. The one frame (`live` only until the first frame is in) means a
picture is what the window looked like when Task View opened.

**GPU memory** was not informative: `nvidia-smi` read 14.5 GiB used closed and +50 MiB open, with 3 or 24 windows alike. The
nested compositor draws with the host's GPU but the windows are tiny terminals at 1280x800, so the buffers are small
against the noise of the desktop. It says nothing about large windows (a 2560x1440 buffer is about 15 MB) at the real size.

## What the measurement does not show (open)

- The real desktop's own compositor and GPU (NVIDIA driver, 2560x1440 or larger, scaling): the nested session is the same
  Hyprland and Quickshell build but a different output path. Run `scripts/measure-capture` there, or open Task View on a
  workspace with a browser and a few big windows, and look.
- Windows that are not terminals: a video player or a game on a hidden workspace may give a stale or black frame (a hidden
  workspace's window need not be repainted). The plugin cannot tell a stale frame from a fresh one.
- Hyprland's `ecosystem:enforce_permissions`: when a user turns it on and does not allow Quickshell to capture, no frame ever
  arrives.

## Fallbacks (what the plugin does)

1. **No frame yet:** the tile shows the app's icon, large, and its title. The icon stays until a frame arrives, so a window
   whose picture never comes (capture refused, a hidden window that is not repainted) is still a usable tile.
2. **No Screencopy module** (a Quickshell without it, or the protocol missing): `Thumbnail.qml` fails to load behind its
   `Loader`; the tile reports `picture: "unavailable"`, one warning is logged, and every tile shows its icon. Tested by
   breaking the file's import: the grid, the strip, the keys and the clicks all work, `dev errors` shows only that warning.
3. **`TASKVIEW_CAPTURE=off`** in the shell's environment: icons only, nothing captured (for a machine where the pictures
   are slow, or a user who does not want them).
4. **A hung `hyprctl`:** no window list within 4 s closes Task View with a warning; the keyboard is never held by a Task View
   that has nothing to show. Task View also closes itself after 5 minutes without a key or a pointer move.
