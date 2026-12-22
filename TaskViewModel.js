// What Task View decides, with no Quickshell or QML in it, so the same file loads in the shell and under Node
// (tests/taskview_model.test.js): which workspaces the strip lists and in what order, which windows each one holds,
// how the selection moves, how big the tiles are, and what a click on a tile or a workspace sets going.
//
// The order of work, for the caller:
//   1. model = build({ clients, workspaces, blocks, monitor, activeId })       what is on screen
//   2. nav = start(model); nav = move(model, nav, "right", columns)              what is selected
//   3. layout = layoutTiles(count, width, height, options)                       where the tiles go
//   4. steps = focusPlan(window, entry, ctx) / workspacePlan(entry); lines = steps.map(dispatchOf)

var BLOCK_SIZE = 10;
var ALWAYS = 5;                 // the first workspaces of a monitor's block the strip always lists, as Omarchy's bar does
var MINIMIZED = "special:minimized";
var SCRATCHPAD = "special:scratchpad";
var SCRATCH_LABEL = "S";

// How a window's workspace hides it: "visible" (a normal workspace), "minimized", "scratchpad", or "other" (any other
// special workspace, such as the one a Show desktop uses, which focusing would open for all its windows).
function kind(workspaceName) {
  var name = String(workspaceName || "");
  if (name === MINIMIZED) return "minimized";
  if (name === SCRATCHPAD) return "scratchpad";
  if (name.indexOf("special:") === 0) return "other";
  return "visible";
}

function own(map, key) {
  return !!map && typeof map === "object" && Object.prototype.hasOwnProperty.call(map, key);
}

// Omarchy's `monitors/workspaces` (`block<TAB>connector<TAB>identity` per line) as { connector: block }. A line with no
// connector is a monitor that is not plugged in: skipped, as Omarchy's own bar does.
function parseBlocks(text) {
  var blocks = {};
  var lines = String(text || "").split("\n");
  for (var i = 0; i < lines.length; i++) {
    var fields = lines[i].replace(/\r$/, "").split("\t");
    if (/^[0-9]+$/.test(fields[0]) && fields[1]) blocks[fields[1]] = Number(fields[0]);
  }
  return blocks;
}

function blockOfId(id) {
  return Math.floor((id - 1) / BLOCK_SIZE);
}

// The label of workspace `id` on a monitor whose block is `block`: its slot in the block, 10 drawn as "0" like Omarchy's
// bar; a named workspace (negative id) shows its name; an id outside the block shows in full.
function slotLabel(id, block, name) {
  if (id < 0) return typeof name === "string" && name.length > 0 ? name : String(id);
  if (block === null || block === undefined) return typeof name === "string" && name.length > 0 ? name : String(id);
  if (blockOfId(id) !== block) return String(id);
  var slot = ((id - 1) % BLOCK_SIZE) + 1;
  return slot === BLOCK_SIZE ? "0" : String(slot);
}

// The id in a tag `omarchy-minimized-from-<id>` (written by omarchy-hyprland-window-minimize), or null. `tags` is an
// array or an array-like (Quickshell hands some lists over as wrappers).
function minimizedFrom(tags) {
  var list = tags && typeof tags.length === "number" && typeof tags !== "string" ? Array.prototype.slice.call(tags) : [];
  for (var i = 0; i < list.length; i++) {
    var found = /^omarchy-minimized-from-([1-9][0-9]{0,9})$/.exec(String(list[i]));
    if (found) return Number(found[1]);
  }
  return null;
}

// The ids the strip lists for `monitor`, in order, as { id, guest, named }: the first five of the monitor's block always,
// then the rest of the block that exist (or hold a minimized window's home), ascending; then guests (workspaces of an
// unplugged monitor that have no room in its own block), ascending; then the named ones (negative ids), in the order
// Hyprland made them. The active workspace is always there. Omarchy's bar (Workspaces.qml `workspaceIds()`) and StartBar's
// Sections (DockSections.js) are the references; StartBar draws a subset of these, in the same order and with the same labels.
function stripIds(workspaces, blocks, monitor, activeId, homes) {
  var block = own(blocks, monitor) ? blocks[monitor] : null;
  if (block === null) block = activeId > 0 ? blockOfId(activeId) : 0;
  var inBlock = {};
  var guests = {};
  var named = [];
  var i;
  for (i = 1; i <= ALWAYS; i++) inBlock[block * BLOCK_SIZE + i] = true;
  var list = Array.isArray(workspaces) ? workspaces : [];
  for (i = 0; i < list.length; i++) {
    var w = list[i];
    if (!w || typeof w.id !== "number" || String(w.name || "").indexOf("special:") === 0) continue;
    if (w.id > 0 && blockOfId(w.id) === block) inBlock[w.id] = true;
    else if (w.id > 0 && w.monitor === monitor) guests[w.id] = true;
    else if (w.id < 0 && w.monitor === monitor) named.push(w.id);
  }
  for (i = 0; i < (homes || []).length; i++) if (blockOfId(homes[i]) === block) inBlock[homes[i]] = true;
  if (activeId > 0) {
    if (blockOfId(activeId) === block) inBlock[activeId] = true;
    else guests[activeId] = true;
  }
  var ascending = function (a, b) { return a - b; };
  var out = [];
  Object.keys(inBlock).map(Number).sort(ascending).forEach(function (id) { out.push({ id: id, guest: false, named: false }); });
  Object.keys(guests).map(Number).sort(ascending).forEach(function (id) { out.push({ id: id, guest: true, named: false }); });
  named.sort(function (a, b) { return b - a; }).forEach(function (id) { out.push({ id: id, guest: false, named: true }); });
  return { block: block, ids: out };
}

function windowOf(c, shownKind, workspaceId) {
  return {
    address: String(c.address),
    title: String(c.title || c.class || ""),
    appId: String(c.class || c.initialClass || ""),
    floating: !!c.floating,
    kind: shownKind,                  // "visible", "minimized" or "scratchpad"
    workspace: workspaceId,           // the entry that holds it (for a minimized window, the one it was minimized from)
    history: typeof c.focusHistoryID === "number" && c.focusHistoryID >= 0 ? c.focusHistoryID : 1e9,
  };
}

// The screen of Task View for one monitor, from `hyprctl -j clients` and `hyprctl -j workspaces` (parsed), Omarchy's
// `blocks` (parseBlocks), the monitor's connector name and its active workspace id.
//   -> { entries: [Entry], activeIndex, windowCount }
//   Entry = { key: "ws:<id>" | "scratch", kind: "workspace" | "scratch", id, label, name, active, guest, windows: [Window] }
// Windows within an entry are most recently used first (the focused one is first). A minimized window sits in the entry
// of the workspace it was minimized from (its tag), else the active one; one on another monitor's workspace is left out,
// as are windows the shell cannot focus safely (those on special workspaces other than minimized and the scratchpad).
// The scratchpad entry exists only while it holds a window.
function build(input) {
  var clients = Array.isArray(input && input.clients) ? input.clients : [];
  var blocks = (input && input.blocks) || {};
  var monitor = String((input && input.monitor) || "");
  var activeId = typeof (input && input.activeId) === "number" ? input.activeId : -1;
  var live = [];
  var homes = [];
  var i;
  for (i = 0; i < clients.length; i++) {
    var c = clients[i];
    if (!c || !c.mapped || c.hidden || !c.address) continue;
    var shown = kind(c.workspace && c.workspace.name);
    if (shown === "other") continue;
    live.push({ c: c, kind: shown, from: shown === "minimized" ? minimizedFrom(c.tags) : null });
    if (shown === "minimized" && live[live.length - 1].from !== null) homes.push(live[live.length - 1].from);
  }
  var strip = stripIds(input && input.workspaces, blocks, monitor, activeId, homes);
  var entries = [];
  var byId = {};
  strip.ids.forEach(function (s) {
    var named = "";
    var list = Array.isArray(input && input.workspaces) ? input.workspaces : [];
    for (var n = 0; n < list.length; n++) if (list[n] && list[n].id === s.id) named = String(list[n].name || "");
    var entry = { key: "ws:" + s.id, kind: "workspace", id: s.id, label: slotLabel(s.id, strip.block, named), name: named,
                  active: s.id === activeId, guest: s.guest, windows: [] };
    entries.push(entry);
    byId[s.id] = entry;
  });
  var scratch = { key: "scratch", kind: "scratch", id: 0, label: SCRATCH_LABEL, name: "", active: false, guest: false, windows: [] };
  for (i = 0; i < live.length; i++) {
    var item = live[i];
    var target = null;
    if (item.kind === "scratchpad") target = scratch;
    else if (item.kind === "visible") target = own(byId, item.c.workspace && item.c.workspace.id) ? byId[item.c.workspace.id] : null;
    else if (item.from !== null) target = own(byId, item.from) ? byId[item.from] : null;
    else target = own(byId, activeId) ? byId[activeId] : null;
    if (target) target.windows.push(windowOf(item.c, item.kind, target.id));
  }
  if (scratch.windows.length > 0) entries.push(scratch);
  var count = 0;
  var activeIndex = 0;
  entries.forEach(function (entry, index) {
    entry.windows.sort(function (a, b) {
      if (a.history !== b.history) return a.history - b.history;
      return a.address < b.address ? -1 : a.address > b.address ? 1 : 0;
    });
    count += entry.windows.length;
    if (entry.active) activeIndex = index;
  });
  return { entries: entries, activeIndex: activeIndex, windowCount: count, block: strip.block, monitor: monitor, activeId: activeId };
}

// ------------------------------------------------------------------------------------------------------------------
// Selection. nav = { zone: "grid" | "strip", ws: index into entries, win: index into that entry's windows }.
// The grid shows the windows of entries[nav.ws]; the strip lists the entries. Task View opens on the active workspace with
// its most recently used window selected, or on the strip when that workspace is empty.

function start(model) {
  var ws = model.activeIndex;
  var has = model.entries[ws] && model.entries[ws].windows.length > 0;
  return { zone: has ? "grid" : "strip", ws: ws, win: 0 };
}

// Left and right wrap around, as Tab does in Alt+Tab.
function step(selected, count, delta) {
  if (count <= 0) return 0;
  return (((selected + delta) % count) + count) % count;
}

// Up and down move a whole row of tiles; the first and last rows stop. Past the end of a short last row it lands on the
// last tile.
function stepRows(selected, count, columns, delta) {
  if (count <= 0 || columns <= 0 || delta === 0) return selected;
  var target = selected + delta * columns;
  if (target >= 0 && target < count) return target;
  if (delta > 0) {
    var lastRow = Math.floor((count - 1) / columns);
    return Math.floor(selected / columns) < lastRow ? count - 1 : selected;
  }
  return Math.floor(selected / columns) > 0 ? 0 : selected;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

// The same selection, shown on workspace `ws` (a hover or a click on its strip entry): its first window, the zone kept.
function showWorkspace(model, nav, ws) {
  var index = clamp(ws, 0, Math.max(0, model.entries.length - 1));
  return { zone: nav.zone, ws: index, win: 0 };
}

// What a key does. `key`: "left", "right", "up", "down", "tab", "backtab", "home", "end". `columns`: the grid's columns.
//   grid:  left/right wrap, up/down move a row; down past the last row goes to the strip, up from the strip comes back.
//   strip: left/right pick the neighbouring workspace (no wrap) and show its windows; tab and backtab swap zones.
// A zone with nothing to select is not entered. A key that does nothing returns the same selection.
function move(model, nav, key, columns) {
  var entries = model.entries;
  var ws = clamp(nav.ws, 0, Math.max(0, entries.length - 1));
  var count = entries[ws] ? entries[ws].windows.length : 0;
  var zone = nav.zone === "grid" && count > 0 ? "grid" : "strip";
  var win = clamp(nav.win, 0, Math.max(0, count - 1));
  var next = { zone: zone, ws: ws, win: win };
  var toGrid = function () { return count > 0 ? { zone: "grid", ws: ws, win: win } : next; };
  if (key === "tab" || key === "backtab") return zone === "grid" ? { zone: "strip", ws: ws, win: win } : toGrid();
  if (zone === "grid") {
    if (key === "left") return { zone: "grid", ws: ws, win: step(win, count, -1) };
    if (key === "right") return { zone: "grid", ws: ws, win: step(win, count, 1) };
    if (key === "home") return { zone: "grid", ws: ws, win: 0 };
    if (key === "end") return { zone: "grid", ws: ws, win: count - 1 };
    if (key === "up") return { zone: "grid", ws: ws, win: stepRows(win, count, columns, -1) };
    if (key === "down") {
      var lastRow = columns > 0 ? Math.floor((count - 1) / columns) : 0;
      if (columns > 0 && Math.floor(win / columns) >= lastRow) return { zone: "strip", ws: ws, win: win };
      return { zone: "grid", ws: ws, win: stepRows(win, count, columns, 1) };
    }
    return next;
  }
  if (key === "left") return showWorkspace(model, next, ws - 1);
  if (key === "right") return showWorkspace(model, next, ws + 1);
  if (key === "home") return showWorkspace(model, next, 0);
  if (key === "end") return showWorkspace(model, next, entries.length - 1);
  if (key === "up") return toGrid();
  return next;
}

// What Enter does: { type: "window", window, entry } on a grid tile, { type: "workspace", entry } on the strip, else null.
function pick(model, nav) {
  var entry = model.entries[nav.ws];
  if (!entry) return null;
  if (nav.zone === "grid" && entry.windows[nav.win]) return { type: "window", window: entry.windows[nav.win], entry: entry };
  if (nav.zone === "strip") return { type: "workspace", entry: entry };
  return null;
}

// ------------------------------------------------------------------------------------------------------------------
// Tiles. `count` tiles of aspect `aspect` (width / height of the picture) plus a `footer` of fixed height (icon and
// title) go in a `width` x `height` area with `gap` between them: the number of columns that gives the biggest tiles,
// (on a tie, the fewest rows) tiles no wider than `maxWidth`, and no narrower than `minWidth` (then the area scrolls: the content is taller).
// Each row is centred, so a short last row sits in the middle, and the block is centred in the area when it fits.
//   -> { columns, rows, tileWidth, pictureWidth, pictureHeight, tileHeight, width, height, tiles: [{ x, y }] }   (width/height: the content)
function layoutTiles(count, width, height, options) {
  var o = options || {};
  var gap = typeof o.gap === "number" ? o.gap : 12;
  var footer = typeof o.footer === "number" ? o.footer : 32;
  var aspect = typeof o.aspect === "number" && o.aspect > 0 ? o.aspect : 16 / 9;
  var padding = typeof o.padding === "number" ? o.padding : 0;
  var minWidth = typeof o.minWidth === "number" ? o.minWidth : 140;
  var maxWidth = typeof o.maxWidth === "number" ? o.maxWidth : 520;
  var n = Math.max(0, Math.floor(count));
  if (n === 0 || width <= 0 || height <= 0) return { columns: 0, rows: 0, tileWidth: 0, pictureWidth: 0, pictureHeight: 0, tileHeight: 0, width: 0, height: 0, tiles: [] };
  var best = null;
  for (var columns = 1; columns <= n; columns++) {
    var rows = Math.ceil(n / columns);
    var byWidth = (width - (columns - 1) * gap) / columns;
    var byHeight = ((height - (rows - 1) * gap) / rows - footer - 2 * padding) * aspect + 2 * padding;
    var w = Math.floor(Math.min(byWidth, byHeight, maxWidth));
    if (!best || w > best.w || (w === best.w && rows < best.rows)) best = { columns: columns, rows: rows, w: w };
  }
  var tileWidth = best.w;
  var columnsUsed = best.columns;
  if (tileWidth < minWidth) {
    tileWidth = Math.min(minWidth, Math.floor(width));
    columnsUsed = Math.max(1, Math.min(n, Math.floor((width + gap) / (tileWidth + gap))));
  }
  var rowsUsed = Math.ceil(n / columnsUsed);
  var pictureWidth = Math.max(0, tileWidth - 2 * padding);
  var pictureHeight = Math.round(pictureWidth / aspect);
  var tileHeight = pictureHeight + footer + 2 * padding;
  var contentHeight = rowsUsed * tileHeight + (rowsUsed - 1) * gap;
  var contentWidth = columnsUsed * tileWidth + (columnsUsed - 1) * gap;
  var top = contentHeight < height ? Math.floor((height - contentHeight) / 2) : 0;
  var tiles = [];
  for (var i = 0; i < n; i++) {
    var row = Math.floor(i / columnsUsed);
    var inRow = row === rowsUsed - 1 ? n - row * columnsUsed : columnsUsed;
    var rowWidth = inRow * tileWidth + (inRow - 1) * gap;
    var left = Math.floor((width - rowWidth) / 2);
    tiles.push({ x: left + (i - row * columnsUsed) * (tileWidth + gap), y: top + row * (tileHeight + gap) });
  }
  return { columns: columnsUsed, rows: rowsUsed, tileWidth: tileWidth, pictureWidth: pictureWidth, pictureHeight: pictureHeight, tileHeight: tileHeight,
           width: contentWidth, height: Math.max(contentHeight + top, 0), tiles: tiles };
}

// ------------------------------------------------------------------------------------------------------------------
// Clicks. A plan is a list of steps; `dispatchOf` turns one into the Lua expression Hyprland.dispatch runs, or null for
// a step that is not a dispatch (`unsetAnimation` is for the caller's timer: the window animates in unless told not to).

// A window's address as Hyprland's Lua wants it, or "" for anything that is not one.
function hex(address) {
  var text = String(address || "").trim().toLowerCase();
  if (text.indexOf("0x") !== 0) text = "0x" + text;
  return /^0x[0-9a-f]+$/.test(text) ? text : "";
}

// What a click on a window's tile sets going. A visible window is focused (Hyprland switches to its workspace). A
// minimized one first comes back to the workspace it is shown under (the active one when that is not a numbered
// workspace), then is focused. A floating one is raised.
function focusPlan(window, entry, activeId) {
  var address = hex(window && window.address);
  if (!address) return [];
  var steps = [];
  if (window.kind === "minimized") {
    var home = entry && entry.id > 0 ? entry.id : activeId;
    if (typeof home === "number" && home >= 1) {
      steps.push({ op: "animation", address: address, value: "1" });
      steps.push({ op: "move", address: address, workspace: home });
      steps.push({ op: "unsetAnimation", address: address });
    }
  }
  steps.push({ op: "focus", address: address });
  if (window.floating) steps.push({ op: "raise", address: address });
  return steps;
}

// What a click on a workspace in the strip sets going. The scratchpad entry has nothing to switch to.
function workspacePlan(entry) {
  if (!entry || entry.kind !== "workspace") return [];
  if (entry.id > 0) return [{ op: "workspace", target: String(entry.id) }];
  return /^[A-Za-z0-9_. -]{1,64}$/.test(entry.name || "") ? [{ op: "workspace", target: "name:" + entry.name }] : [];
}

function dispatchOf(step) {
  var window = step.address ? 'window = "address:' + step.address + '"' : "";
  if (step.op === "focus") return "hl.dsp.focus({ " + window + " })";
  if (step.op === "raise") return 'hl.dsp.window.alter_zorder({ mode = "top", ' + window + " })";
  if (step.op === "move") return 'hl.dsp.window.move({ workspace = "' + step.workspace + '", ' + window + " })";
  if (step.op === "animation") return 'hl.dsp.window.set_prop({ prop = "no_anim", value = "' + step.value + '", ' + window + " })";
  if (step.op === "workspace") return 'hl.dsp.focus({ workspace = "' + step.target + '" })';
  return null;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    kind: kind, parseBlocks: parseBlocks, slotLabel: slotLabel, minimizedFrom: minimizedFrom,
    stripIds: stripIds, build: build, start: start, step: step, stepRows: stepRows, showWorkspace: showWorkspace, move: move,
    pick: pick, layoutTiles: layoutTiles, hex: hex, focusPlan: focusPlan, workspacePlan: workspacePlan, dispatchOf: dispatchOf,
  };
}
