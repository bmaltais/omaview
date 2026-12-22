# Task View

A Windows 11-style Task View for the [Omarchy](https://omarchy.org) shell: every window of the monitor as a tile, grouped by
workspace, with a strip of the monitor's workspaces along the bottom. An overlay plugin for Omarchy 4.6's shell
(Quickshell 0.3, Hyprland 0.57 Lua API).

| The workspace the monitor is on | Another workspace, with a minimized window | Light palette | Icons only |
|---|---|---|---|
| ![](docs/screenshots/dark-grid.png) | ![](docs/screenshots/dark-other.png) | ![](docs/screenshots/light-grid.png) | ![](docs/screenshots/icons-grid.png) |

## Use

Install the folder as a plugin and enable it:

```sh
cp -r . ~/.config/omarchy/plugins/io.github.bmaltais.omaview
omarchy plugin enable io.github.bmaltais.omaview
```

Open and close it with `omarchy-shell shell toggle io.github.bmaltais.omaview`, or bind a key in Hyprland to
the Lua dispatcher `{ panel = "io.github.bmaltais.omaview" }` (Omarchy's `default/hypr/helpers.lua`).
The plugin binds no key and has no setting but one environment variable.

- **Grid:** the windows of the selected workspace, most recently used first, the focused one selected. Tiles are as large
  as the area allows (up to a cap), a short last row is centred, and a very long list scrolls.
- **Strip:** the monitor's workspaces in Omarchy's order and labels (the first five of the monitor's block always, then the
  others of the block that exist, then guest workspaces, then named ones; 10 is drawn "0"; a "S" entry for the scratchpad only
  while it holds a window). Each shows its label, the icons of its apps and how many windows. The workspace the monitor is on
  is underlined.
- **Minimized windows** (Omarchy parks them on `special:minimized` and tags where they came from) are tiles of the workspace
  they were minimized from, with a "Minimized" badge. Picking one brings it back to that workspace first.
- **Keys:** arrows move in the grid (Left/Right wrap, Up/Down move a row), Down from the last row goes to the strip, Up comes
  back; Tab and Shift+Tab swap grid and strip; in the strip Left/Right select the neighbouring workspace and show its windows;
  Home/End; Enter picks (a window: focus it, which switches workspace; a strip entry: go to that workspace); Escape closes.
- **Mouse:** moving over a strip entry shows its windows, a click on a tile focuses it, a click on a strip entry goes to that
  workspace, a click on the empty space closes.
- It opens on the monitor that has the focus, shows that monitor's workspaces only, leaves the bars in sight (it fills what
  they leave), and holds the keyboard while it is open. It closes itself after 5 minutes without input, and if `hyprctl` does not
  answer within 4 s.

## Pictures

Each tile in the grid shows the window's picture (one frame taken when the tile appears, via Quickshell's `ScreencopyView`) and
the app's icon and title below; until a picture arrives, or when none can be had, the tile shows the icon large.
`TASKVIEW_CAPTURE=off` in the shell's environment turns pictures off. What was measured, and the fallbacks, are in
[docs/capture.md](docs/capture.md).

## Develop

- `scripts/check`: the logic's tests (`tests/taskview_model.test.js`, under Node), Omarchy's manifest check, shellcheck. No compositor.
- `scripts/taskview-dev`: the [omarchy-plugin-devkit](https://github.com/bmaltais/omarchy-plugin-devkit)'s `dev`, set up for this
  plugin (`OMARCHY_PLUGIN_DEVKIT` if the kit is not at `~/github/omarchy-plugin-devkit`): a nested Hyprland and Omarchy shell out
  of reach of your mouse and keyboard. `scripts/taskview-dev up`, `run foot -a foot sleep 600` for windows, `toggle`, `state`,
  `layout` (where the tiles and strip are, and each tile's picture state), `key Right`, `click X Y`, `shot FILE`, `errors`, `down`.
  Editing a file of the plugin while a session runs ends that session's shell: `down` and `up` again.
- `scripts/measure-capture`, `scripts/screenshots OUTDIR PREFIX`: a scene of windows on three workspaces with one minimized
  (`scripts/scene.sh`), measured or photographed. `TASKVIEW_COLORS=<colors.toml>` gives the session another palette.

| File | What it is |
|---|---|
| `TaskViewModel.js` | Everything decided without Quickshell: strip order and labels, grouping, selection, tile layout, click plans |
| `TaskView.qml` | The overlay: loading, window, keys, actions |
| `Tile.qml`, `Thumbnail.qml`, `StripEntry.qml` | A window tile, its picture (behind a `Loader`), a strip entry |
| `i18n/en.json` | Texts |

## Verified

On the owner's real Omarchy 4.6 desktop (2026-12-22): opening with Super+Tab (via omadows) and the Task View button
(via StartBar), the grid, strip, keys and mouse, and focusing windows across workspaces. Not covered: several monitors, and
pictures of very large or video windows on hidden workspaces.

## With omadows and StartBar

[omadows](https://github.com/bmaltais/omadows) installs this plugin from a pinned commit (`extras on taskview`) and binds
Win+Tab to it; [StartBar](https://github.com/bmaltais/StartBar) can show a Task View button that opens it
(`showTaskView` and `taskViewCommand`). Neither is required: the plugin stands alone.

MIT licensed.
