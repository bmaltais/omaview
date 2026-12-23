// Task View, Windows 11 style: every window of the monitor as a tile, grouped by workspace, and a strip of the
// monitor's workspaces. An overlay plugin: `omarchy-shell shell toggle <id>` (or Hyprland's `{ panel = <id> }`) opens and
// closes it, and while it is open it has the keyboard. See README.md; the decisions are in TaskViewModel.js.
import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons
import "TaskViewModel.js" as Model

Item {
  id: root

  property var shell: null
  property var manifest: null

  readonly property string pluginId: "io.github.bmaltais.omaview"
  // Overlay contract: the shell reads `opened` to tell whether a toggle opens or closes.
  property bool opened: false
  property bool loaded: false                  // its window list is in
  property var model: ({ entries: [], activeIndex: 0, windowCount: 0, block: 0, monitor: "", activeId: -1 })
  property var nav: ({ zone: "grid", ws: 0, win: 0 })
  property string screenName: ""
  property real aspect: 16 / 9
  property var unsetAnimations: []

  readonly property int idleLimit: 300000      // ms without a key or a pointer move: let go, whatever went wrong
  readonly property int loadLimit: 4000        // ms to get the window list
  // Whether windows get a picture. Only the tiles in the grid take one (so one workspace at a time, and their buffers go with
  // the tiles); a window whose picture does not come keeps its icon. TASKVIEW_CAPTURE=off shows icons only (docs/capture.md).
  readonly property bool captureOn: (Quickshell.env("TASKVIEW_CAPTURE") || "auto") !== "off"

  readonly property var shownEntry: model.entries.length > nav.ws ? model.entries[nav.ws] : null
  readonly property var shownWindows: shownEntry ? shownEntry.windows : []
  readonly property bool visibleNow: opened && loaded
  // The screen of the monitor that had the focus when it opened (a binding on `screen` itself would loop with `visible`).
  readonly property var targetScreen: {
    for (var i = 0; i < Quickshell.screens.length; i++)
      if (Quickshell.screens[i].name === root.screenName) return Quickshell.screens[i]
    return Quickshell.screens.length > 0 ? Quickshell.screens[0] : null
  }

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  onNavChanged: Qt.callLater(view.reveal)
  onShownEntryChanged: { gridArea.contentY = 0; Qt.callLater(view.reveal) }

  IpcHandler {
    target: root.pluginId
    function state(): string {
      return JSON.stringify({ opened: root.opened, loaded: root.loaded, zone: root.nav.zone, workspace: root.nav.ws, selected: root.nav.win,
                              entries: root.model.entries.length, windows: root.model.windowCount, shown: root.shownWindows.length })
    }
    // Where the tiles and the strip are on the screen, and what each tile shows, for a script that wants to hover or click one.
    function layout(): string { return JSON.stringify(root.visibleNow ? view.geometry() : { tiles: [] }) }
  }

  // ---------------------------------------------------------------- the shell's calls

  function open(payloadJson) {
    root.opened = true
    root.loaded = false
    root.pointerRest = null
    root.pointerLive = false
    root.screenName = ""
    root.model = { entries: [], activeIndex: 0, windowCount: 0, block: 0, monitor: "", activeId: -1 }
    idle.restart()
    loadTimeout.restart()
    if (!source.running) source.running = true
  }

  // The shell hides the overlay by calling this (a second toggle).
  function close() {
    root.opened = false
    idle.stop()
    loadTimeout.stop()
  }

  // Close from inside (Escape, a pick, a click beside the tiles): tell the shell too, so its toggle stays in step.
  function dismiss() {
    root.close()
    if (root.shell && typeof root.shell.hide === "function") root.shell.hide(root.pluginId)
  }

  // ---------------------------------------------------------------- what is on screen

  // One process, four answers: the windows, the workspaces, the monitors (which one has the focus, and what it shows: Hyprland's
  // own word, not a cached copy), and Omarchy's file of which monitor has which block of ten.
  Process {
    id: source
    command: ["bash", "-c", 'hyprctl -j clients && echo "@@" && hyprctl -j workspaces && echo "@@" && hyprctl -j monitors && echo "@@" && '
      + 'cat "${XDG_STATE_HOME:-$HOME/.local/state}/omarchy/monitors/workspaces" 2>/dev/null; true']
    stdout: StdioCollector { onStreamFinished: root.onSource(text) }
    onExited: function (code) { if (root.opened && !root.loaded && code !== 0) root.fail("hyprctl exited with " + code) }
  }

  function onSource(text) {
    if (!root.opened) return
    var parts = String(text).split("\n@@\n")
    var clients = []
    var workspaces = []
    var monitor = null
    try {
      clients = JSON.parse(parts[0])
      workspaces = JSON.parse(parts[1])
      var monitors = JSON.parse(parts[2])
      for (var i = 0; i < monitors.length && !monitor; i++) if (monitors[i].focused) monitor = monitors[i]
      if (!monitor && monitors.length > 0) monitor = monitors[0]
    } catch (error) {
      root.fail("could not read the window list: " + error)
      return
    }
    if (!monitor) { root.fail("no monitor"); return }
    root.screenName = monitor.name
    var turned = monitor.transform % 2 === 1       // a monitor turned a quarter shows its width as its height
    root.aspect = monitor.height > 0 && monitor.width > 0 ? (turned ? monitor.height / monitor.width : monitor.width / monitor.height) : 16 / 9
    var built = Model.build({ clients: clients, workspaces: workspaces, blocks: Model.parseBlocks(parts[3] || ""), monitor: monitor.name,
                              activeId: monitor.activeWorkspace ? monitor.activeWorkspace.id : -1 })
    root.model = built
    root.nav = Model.start(built)
    root.loaded = true
    loadTimeout.stop()
    view.forceActiveFocus()
  }

  function fail(message) {
    console.warn("taskview: " + message)
    root.dismiss()
  }

  // A hung hyprctl must not leave a fullscreen window that holds the keyboard.
  Timer { id: loadTimeout; interval: root.loadLimit; onTriggered: if (!root.loaded) root.fail("no answer from hyprctl") }
  // The same for a Task View that is up and untouched for a long time.
  Timer { id: idle; interval: root.idleLimit; onTriggered: root.dismiss() }
  // Windows brought back from minimized animate in unless told not to.
  Timer {
    id: unsetTimer
    interval: 400
    onTriggered: {
      var addresses = root.unsetAnimations
      root.unsetAnimations = []
      for (var i = 0; i < addresses.length; i++)
        Hyprland.dispatch(Model.dispatchOf({ op: "animation", address: addresses[i], value: "unset" }))
    }
  }

  // ---------------------------------------------------------------- actions

  function run(steps) {
    for (var i = 0; i < steps.length; i++) {
      if (steps[i].op === "unsetAnimation") {
        root.unsetAnimations = root.unsetAnimations.concat([steps[i].address])
        unsetTimer.restart()
        continue
      }
      var line = Model.dispatchOf(steps[i])
      if (line) Hyprland.dispatch(line)
    }
  }

  function pickWindow(entryIndex, windowIndex) {
    var entry = root.model.entries[entryIndex]
    var window = entry ? entry.windows[windowIndex] : null
    if (!window) return
    // Run first, then close: closing hands the plugin back to the shell, after which `root.run` is no longer callable.
    root.run(Model.focusPlan(window, entry, root.model.activeId))
    root.dismiss()
  }

  function pickWorkspace(entryIndex) {
    root.run(Model.workspacePlan(root.model.entries[entryIndex]))
    root.dismiss()
  }

  function pickSelected() {
    var chosen = Model.pick(root.model, root.nav)
    if (!chosen) return
    if (chosen.type === "window") root.pickWindow(root.nav.ws, root.nav.win)
    else root.pickWorkspace(root.nav.ws)
  }

  // Only a real movement of the pointer selects: one resting where a tile appears is reported once by Qt as the tile
  // arrives under it, and must not take the choice from the keys. The first position after opening is only noted.
  property var pointerRest: null          // where the pointer was when it opened
  property bool pointerLive: false        // it has moved since
  function pointerMoved(x, y) {
    idle.restart()
    if (root.pointerLive) return true
    if (root.pointerRest === null) { root.pointerRest = { x: x, y: y }; return false }
    if (root.pointerRest.x === x && root.pointerRest.y === y) return false
    root.pointerLive = true
    return true
  }

  function press(key) {
    root.nav = Model.move(root.model, root.nav, key, view.layout.columns)
  }

  // ---------------------------------------------------------------- icons and pictures

  function hex(address) { return Model.hex(address) }

  function toplevelFor(address) {
    var want = root.hex(address)
    var list = Hyprland.toplevels ? Hyprland.toplevels.values : []
    for (var i = 0; i < list.length; i++)
      if (root.hex(list[i].address) === want) return list[i]
    return null
  }

  // The app's icon file, or the generic one, or nothing (an unknown name would draw Qt's magenta checkerboard).
  function iconFor(appId) {
    var entry = appId ? DesktopEntries.heuristicLookup(appId) : null
    return Quickshell.iconPath(entry && entry.icon ? entry.icon : String(appId).toLowerCase(), true)
      || Quickshell.iconPath("application-x-executable", true)
  }

  function badgeFor(kind) {
    return kind === "minimized" ? strings.t("minimized") : kind === "scratchpad" ? strings.t("scratchpad") : ""
  }

  function iconsOf(entry) {
    var out = []
    var seen = {}
    for (var i = 0; i < entry.windows.length && out.length < 3; i++) {
      var id = entry.windows[i].appId
      if (seen[id]) continue
      seen[id] = true
      out.push(root.iconFor(id))
    }
    return out
  }

  // ---------------------------------------------------------------- the window

  PanelWindow {
    id: window
    visible: root.visibleNow && root.targetScreen !== null
    screen: root.targetScreen
    color: "transparent"
    WlrLayershell.namespace: "taskview"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: root.visibleNow ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None
    // Fill what the bars leave, so they stay in sight and a taskbar button can still close it.
    exclusionMode: ExclusionMode.Normal
    anchors { top: true; bottom: true; left: true; right: true }

    FocusScope {
      id: view
      anchors.fill: parent
      focus: true

      readonly property int outer: Style.space(24)
      readonly property int gap: Style.space(14)
      readonly property int stripHeight: Style.space(64) + Style.space(12)
      readonly property var layout: Model.layoutTiles(root.shownWindows.length, gridArea.width, gridArea.height,
        { gap: gap, footer: Style.space(34), padding: Style.space(6), aspect: root.aspect, minWidth: Style.space(180), maxWidth: Style.space(560) })

      // Keep the selected tile in sight when the grid scrolls (more windows than fit at the smallest tile size).
      function reveal() {
        var tile = root.nav.zone === "grid" ? layout.tiles[root.nav.win] : null
        if (!tile) return
        if (tile.y < gridArea.contentY) gridArea.contentY = tile.y
        else if (tile.y + layout.tileHeight > gridArea.contentY + gridArea.height) gridArea.contentY = tile.y + layout.tileHeight - gridArea.height
      }

      function geometry() {
        var tiles = []
        for (var i = 0; i < tileRepeater.count; i++) {
          var tile = tileRepeater.itemAt(i)
          if (!tile) continue
          var p = tile.mapToItem(null, 0, 0)
          tiles.push({ x: Math.round(p.x), y: Math.round(p.y), width: Math.round(tile.width), height: Math.round(tile.height),
                       title: tile.entry.title, kind: tile.entry.kind, current: tile.current, picture: tile.pictureState })
        }
        var strip = []
        for (var s = 0; s < stripRepeater.count; s++) {
          var item = stripRepeater.itemAt(s)
          if (!item) continue
          var q = item.mapToItem(null, 0, 0)
          strip.push({ x: Math.round(q.x), y: Math.round(q.y), width: Math.round(item.width), height: Math.round(item.height),
                       label: item.label, count: item.count, shown: item.shown })
        }
        return { zone: root.nav.zone, workspace: root.nav.ws, selected: root.nav.win, columns: view.layout.columns, tiles: tiles, strip: strip }
      }

      Keys.onPressed: function (event) {
        idle.restart()
        var key = null
        if (event.key === Qt.Key_Escape) { root.dismiss(); event.accepted = true; return }
        if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) { root.pickSelected(); event.accepted = true; return }
        if (event.key === Qt.Key_Left) key = "left"
        else if (event.key === Qt.Key_Right) key = "right"
        else if (event.key === Qt.Key_Up) key = "up"
        else if (event.key === Qt.Key_Down) key = "down"
        else if (event.key === Qt.Key_Home) key = "home"
        else if (event.key === Qt.Key_End) key = "end"
        else if (event.key === Qt.Key_Backtab || (event.key === Qt.Key_Tab && (event.modifiers & Qt.ShiftModifier))) key = "backtab"
        else if (event.key === Qt.Key_Tab) key = "tab"
        if (key) { root.press(key); event.accepted = true }
      }

      // The scrim: the theme's own background, a little see-through. A click on it calls Task View off.
      Rectangle {
        anchors.fill: parent
        color: Commons.Util.alpha(Commons.Color.background, 0.94)
        MouseArea {
          anchors.fill: parent
          onClicked: root.dismiss()
          onPositionChanged: idle.restart()
          hoverEnabled: true
        }
      }

      // The windows of the shown workspace.
      Flickable {
        id: gridArea
        x: view.outer
        y: view.outer
        width: parent.width - 2 * view.outer
        height: parent.height - 2 * view.outer - view.stripHeight - view.gap
        contentWidth: width
        contentHeight: Math.max(view.layout.height, height)
        clip: true
        interactive: contentHeight > height
        boundsBehavior: Flickable.StopAtBounds

        Repeater {
          id: tileRepeater
          model: root.visibleNow ? root.shownWindows : []
          delegate: Tile {
            required property var modelData
            required property int index
            x: view.layout.tiles[index] ? view.layout.tiles[index].x : 0
            y: view.layout.tiles[index] ? view.layout.tiles[index].y : 0
            width: view.layout.tileWidth
            height: view.layout.tileHeight
            padding: Style.space(6)
            pictureWidth: view.layout.pictureWidth
            pictureHeight: view.layout.pictureHeight
            entry: modelData
            current: root.nav.zone === "grid" && index === root.nav.win
            capture: root.visibleNow && root.captureOn
            toplevel: root.toplevelFor(modelData.address)
            iconSource: root.iconFor(modelData.appId)
            badge: root.badgeFor(modelData.kind)
            onPointerMoved: function (x, y) { if (root.pointerMoved(x, y)) root.nav = { zone: "grid", ws: root.nav.ws, win: index } }
            onPicked: root.pickWindow(root.nav.ws, index)
          }
        }
      }

      Text {
        visible: root.loaded && root.shownWindows.length === 0
        anchors.centerIn: gridArea
        textFormat: Text.PlainText
        text: strings.t("empty")
        color: Commons.Color.foreground
        opacity: 0.7
        font.family: Style.font.family
        font.pixelSize: Style.font.title
      }

      // The monitor's workspaces, at the bottom.
      Flickable {
        id: stripArea
        x: view.outer
        y: parent.height - view.outer - view.stripHeight + Style.space(6)
        width: parent.width - 2 * view.outer
        height: Style.space(64)
        contentWidth: Math.max(width, stripRow.width)
        contentHeight: height
        clip: true
        interactive: stripRow.width > width
        boundsBehavior: Flickable.StopAtBounds

        Row {
          id: stripRow
          x: Math.max(0, (stripArea.width - width) / 2)
          spacing: Style.space(10)

          Repeater {
            id: stripRepeater
            model: root.visibleNow ? root.model.entries : []
            delegate: StripEntry {
              required property var modelData
              required property int index
              label: modelData.label
              count: modelData.windows.length
              icons: root.iconsOf(modelData)
              shown: index === root.nav.ws
              focused: root.nav.zone === "strip" && index === root.nav.ws
              active: modelData.active
              guest: modelData.guest
              onPointerMoved: function (x, y) { if (root.pointerMoved(x, y) && root.nav.ws !== index) root.nav = Model.showWorkspace(root.model, root.nav, index) }
              onPicked: root.pickWorkspace(index)
            }
          }
        }
      }
    }
  }
}
