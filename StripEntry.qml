// One workspace in the strip at the bottom of Task View: its label, how many windows it holds, and their app icons.
import QtQuick
import qs.Commons
import qs.Commons as Commons

Rectangle {
  id: item

  property string label: ""
  property int count: 0
  property var icons: []           // up to three icon file URLs
  property bool shown: false       // its windows are the ones in the grid
  property bool focused: false     // the keyboard is on the strip, and on this entry
  property bool active: false      // the workspace the monitor is on
  property bool guest: false       // a workspace that is only visiting this monitor

  signal pointerMoved(real x, real y)
  signal picked()

  implicitWidth: Math.max(Style.space(88), content.implicitWidth + Style.space(20))
  implicitHeight: Style.space(64)
  radius: 8
  color: shown ? Commons.Util.alpha(Commons.Color.accent, 0.20)
                : mouse.containsMouse ? Commons.Util.alpha(Commons.Color.foreground, 0.07) : Commons.Util.alpha(Commons.Color.foreground, 0.03)
  border.width: focused ? 2 : 0
  border.color: Commons.Color.accent

  Column {
    id: content
    anchors.centerIn: parent
    spacing: Style.space(4)

    Text {
      anchors.horizontalCenter: parent.horizontalCenter
      textFormat: Text.PlainText
      text: item.label
      color: Commons.Color.foreground
      opacity: item.guest ? 0.7 : 1
      font.family: Style.font.family
      font.pixelSize: Style.font.title
      font.bold: item.active
    }
    Row {
      anchors.horizontalCenter: parent.horizontalCenter
      spacing: Style.space(3)
      Repeater {
        model: item.icons
        delegate: Image {
          required property var modelData
          width: 16
          height: 16
          sourceSize: Qt.size(32, 32)
          source: modelData
          asynchronous: true
          fillMode: Image.PreserveAspectFit
        }
      }
      Text {
        visible: item.count > item.icons.length || item.count === 0
        textFormat: Text.PlainText
        text: item.count === 0 ? "·" : "×" + item.count
        color: Commons.Color.foreground
        opacity: 0.6
        font.family: Style.font.family
        font.pixelSize: Style.font.bodySmall
      }
    }
  }

  // The workspace the monitor is on.
  Rectangle {
    visible: item.active
    anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 4 }
    width: Style.space(20)
    height: 3
    radius: 1.5
    color: Commons.Color.accent
  }

  MouseArea {
    id: mouse
    anchors.fill: parent
    hoverEnabled: true
    onPositionChanged: function (mouse) { var p = mapToItem(null, mouse.x, mouse.y); item.pointerMoved(p.x, p.y) }
    onClicked: item.picked()
  }
}
