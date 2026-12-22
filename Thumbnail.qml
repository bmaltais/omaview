// The picture of one window. Kept in a file of its own, behind a Loader in Tile.qml, so a Quickshell without the
// Screencopy module (or with the protocol turned off) fails this file only: the tile keeps its icon and title.
import QtQuick
import Quickshell.Wayland

ScreencopyView {
  id: view

  property var toplevel: null     // the Hyprland toplevel to take the picture of
  property bool capturing: false  // true while Task View is up: nothing is captured before or after
  property size limit: Qt.size(0, 0)

  constraintSize: limit
  // One frame, then a still: Task View shows what the windows looked like when it opened, and a held capture of many
  // large windows costs video memory.
  live: capturing && !hasContent
  captureSource: capturing && toplevel ? toplevel.wayland : null
}
