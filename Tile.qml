// One window of Task View: its picture (or, until there is one, its app's icon, large) above the app icon and title.
import QtQuick
import qs.Commons
import qs.Commons as Commons

Rectangle {
  id: tile

  property var entry: ({})
  property bool current: false
  property bool capture: false     // whether to take its picture at all (TASKVIEW_CAPTURE=off: no)
  property var toplevel: null      // the Hyprland toplevel, for the picture
  property string iconSource: ""
  property string badge: ""        // "Minimized", "Scratchpad" or ""
  property real padding: 6
  property real pictureWidth: width - 2 * padding
  property real pictureHeight: Math.round(pictureWidth * 9 / 16)
  readonly property bool pictured: thumbnail.item ? thumbnail.item.hasContent : false
  readonly property string pictureState: !capture ? "off" : thumbnail.status === Loader.Error ? "unavailable" : pictured ? "picture" : "waiting"

  signal pointerMoved(real x, real y)
  signal picked()

  radius: 8
  color: current ? Commons.Util.alpha(Commons.Color.accent, 0.20)
                 : mouse.containsMouse ? Commons.Util.alpha(Commons.Color.foreground, 0.07) : Commons.Util.alpha(Commons.Color.foreground, 0.03)
  border.width: current ? 2 : 0
  border.color: Commons.Color.accent

  Rectangle {
    id: picture
    x: tile.padding
    y: tile.padding
    width: tile.pictureWidth
    height: tile.pictureHeight
    radius: 4
    clip: true
    color: Commons.Util.alpha(Commons.Color.foreground, 0.06)

    Loader {
      id: thumbnail
      anchors.centerIn: parent
      active: tile.capture
      source: "Thumbnail.qml"
      onStatusChanged: if (status === Loader.Error) console.warn("taskview: no window pictures, showing icons: ")
    }
    Binding { target: thumbnail.item; property: "toplevel"; value: tile.toplevel; when: thumbnail.item }
    Binding { target: thumbnail.item; property: "capturing"; value: tile.capture; when: thumbnail.item }
    Binding { target: thumbnail.item; property: "limit"; value: Qt.size(picture.width, picture.height); when: thumbnail.item }

    // Until a frame is in (a window on a hidden workspace may give none, or the protocol may be off), its app's icon.
    Image {
      anchors.centerIn: parent
      visible: !tile.pictured
      width: Math.min(picture.height * 0.55, 96)
      height: width
      sourceSize: Qt.size(192, 192)
      source: tile.iconSource
      asynchronous: true
      fillMode: Image.PreserveAspectFit
    }

    // "Minimized" or "Scratchpad" over the corner of its picture.
    Rectangle {
      visible: tile.badge !== ""
      anchors { left: parent.left; bottom: parent.bottom; margins: 4 }
      radius: 4
      width: badgeText.implicitWidth + 10
      height: badgeText.implicitHeight + 4
      color: Commons.Util.alpha(Commons.Color.background, 0.85)
      Text {
        id: badgeText
        anchors.centerIn: parent
        textFormat: Text.PlainText
        text: tile.badge
        color: Commons.Color.foreground
        font.family: Style.font.family
        font.pixelSize: Style.font.bodySmall
      }
    }
  }

  Row {
    anchors { left: parent.left; right: parent.right; top: picture.bottom; margins: tile.padding }
    anchors.topMargin: Style.space(6)
    spacing: Style.space(6)

    Image {
      anchors.verticalCenter: parent.verticalCenter
      width: 18
      height: 18
      sourceSize: Qt.size(36, 36)
      source: tile.iconSource
      asynchronous: true
      fillMode: Image.PreserveAspectFit
    }
    Text {
      anchors.verticalCenter: parent.verticalCenter
      width: parent.width - 18 - parent.spacing
      textFormat: Text.PlainText
      text: tile.entry.title || ""
      elide: Text.ElideRight
      maximumLineCount: 1
      color: Commons.Color.foreground
      font.family: Style.font.family
      font.pixelSize: Style.font.body
    }
  }

  MouseArea {
    id: mouse
    anchors.fill: parent
    hoverEnabled: true
    // Only a real movement selects: a pointer resting where the tile appears must not take the choice from the keys.
    onPositionChanged: function (mouse) { var p = mapToItem(null, mouse.x, mouse.y); tile.pointerMoved(p.x, p.y) }
    onClicked: tile.picked()
  }
}
