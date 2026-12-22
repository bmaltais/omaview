// Task View's logic (TaskViewModel.js) under Node: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const m = require("../TaskViewModel.js");

const win = (address, ws, history, extra = {}) => ({
  address, mapped: true, hidden: false, monitor: 0, class: "app-" + address, title: "Title " + address,
  floating: false, workspace: { id: ws, name: String(ws) }, focusHistoryID: history, tags: [], ...extra,
});
const minimized = (address, history, from) => win(address, -98, history, {
  workspace: { id: -98, name: "special:minimized" }, tags: from ? ["omarchy-minimized-from-" + from] : [],
});
const space = (id, monitor = "A", name = String(id)) => ({ id, name, monitor });
const input = (clients, workspaces, extra = {}) => ({ clients, workspaces, blocks: { A: 0, B: 1 }, monitor: "A", activeId: 1, ...extra });
const ids = (model) => model.entries.map((e) => e.id);

test("kind of a workspace", () => {
  assert.equal(m.kind("3"), "visible");
  assert.equal(m.kind("special:minimized"), "minimized");
  assert.equal(m.kind("special:scratchpad"), "scratchpad");
  assert.equal(m.kind("special:showdesktop0"), "other");
  assert.equal(m.kind(undefined), "visible");
});

test("parseBlocks reads Omarchy's file and skips a monitor that is not plugged in", () => {
  assert.deepEqual(m.parseBlocks("0\tDP-1\tid1\n1\tHDMI-A-1\tid2\n2\t\tid3\nx\ty\n"), { "DP-1": 0, "HDMI-A-1": 1 });
  assert.deepEqual(m.parseBlocks(undefined), {});
});

test("slotLabel agrees with StartBar: slot of the block, 10 as 0, ids outside in full, names for named ones", () => {
  assert.equal(m.slotLabel(3, 0, "3"), "3");
  assert.equal(m.slotLabel(10, 0, "10"), "0");
  assert.equal(m.slotLabel(13, 1, "13"), "3");
  assert.equal(m.slotLabel(20, 1, "20"), "0");
  assert.equal(m.slotLabel(13, 0, "13"), "13");
  assert.equal(m.slotLabel(-1337, 0, "mail"), "mail");
  assert.equal(m.slotLabel(-1337, 0, ""), "-1337");
  assert.equal(m.slotLabel(7, null, "7"), "7");
});

test("minimizedFrom reads the tag, from an array or an array-like", () => {
  assert.equal(m.minimizedFrom(["x", "omarchy-minimized-from-4"]), 4);
  assert.equal(m.minimizedFrom({ length: 1, 0: "omarchy-minimized-from-12" }), 12);
  assert.equal(m.minimizedFrom(["omarchy-minimized-from-0", "omarchy-minimized-from-x"]), null);
  assert.equal(m.minimizedFrom(undefined), null);
  assert.equal(m.minimizedFrom("omarchy-minimized-from-3"), null);
});

test("strip: the first five of the block always, then the rest that exist, ascending", () => {
  const model = m.build(input([], [space(1), space(8), space(6), space(2)]));
  assert.deepEqual(ids(model), [1, 2, 3, 4, 5, 6, 8]);
  assert.deepEqual(model.entries.map((e) => e.label), ["1", "2", "3", "4", "5", "6", "8"]);
});

test("strip: the second monitor's block starts at 11 and is labelled 1..", () => {
  const model = m.build(input([], [space(11, "B"), space(20, "B")], { monitor: "B", activeId: 11 }));
  assert.deepEqual(ids(model), [11, 12, 13, 14, 15, 20]);
  assert.deepEqual(model.entries.map((e) => e.label), ["1", "2", "3", "4", "5", "0"]);
});

test("strip: guests follow the block, then named ones in creation order; other monitors' workspaces are not listed", () => {
  const model = m.build(input([], [
    space(1), space(21, "A"), space(12, "B"), space(-1338, "A", "chat"), space(-1337, "A", "mail"), space(25, "A"),
  ]));
  assert.deepEqual(ids(model), [1, 2, 3, 4, 5, 21, 25, -1337, -1338]);
  assert.deepEqual(model.entries.map((e) => [e.guest, e.label]).slice(5), [[true, "21"], [true, "25"], [false, "mail"], [false, "chat"]]);
});

test("strip: the active workspace is always listed, even without a workspaces list; with no block known it is its own block", () => {
  assert.deepEqual(ids(m.build({ clients: [], workspaces: [], blocks: {}, monitor: "A", activeId: 37 })), [31, 32, 33, 34, 35, 37]);
  assert.deepEqual(ids(m.build({ clients: [], workspaces: [], blocks: { A: 0 }, monitor: "A", activeId: 22 })), [1, 2, 3, 4, 5, 22]);
});

test("strip: special workspaces are never entries", () => {
  const model = m.build(input([], [space(1), { id: -98, name: "special:minimized", monitor: "A" }, { id: -99, name: "special:scratchpad", monitor: "A" }]));
  assert.deepEqual(ids(model), [1, 2, 3, 4, 5]);
});

test("windows are grouped by workspace, most recently used first, the focused one first", () => {
  const model = m.build(input([win("0xc", 1, 2), win("0xa", 1, 0), win("0xb", 1, 1), win("0xd", 2, 3)], [space(1), space(2)]));
  assert.deepEqual(model.entries[0].windows.map((w) => w.address), ["0xa", "0xb", "0xc"]);
  assert.deepEqual(model.entries[1].windows.map((w) => w.address), ["0xd"]);
  assert.equal(model.windowCount, 4);
});

test("windows: unmapped, hidden, address-less and null clients are left out; a missing history sorts last", () => {
  const model = m.build(input([
    win("0xa", 1, 0), win("0xb", 1, 1, { mapped: false }), win("0xc", 1, 2, { hidden: true }), win("0xd", 1, 3, { address: "" }), null,
    win("0xf", 1, undefined), win("0xe", 1, 5),
  ], [space(1)]));
  assert.deepEqual(model.entries[0].windows.map((w) => w.address), ["0xa", "0xe", "0xf"]);
});

test("windows: ties in history fall back to the address, so the order is stable", () => {
  const model = m.build(input([win("0xb", 1, 1), win("0xa", 1, 1)], [space(1)]));
  assert.deepEqual(model.entries[0].windows.map((w) => w.address), ["0xa", "0xb"]);
});

test("windows on another monitor's workspace are not shown", () => {
  const model = m.build(input([win("0xa", 1, 0), win("0xb", 12, 1, { monitor: 1 })], [space(1), space(12, "B")]));
  assert.equal(model.windowCount, 1);
});

test("a minimized window goes to the workspace it was minimized from and keeps its kind", () => {
  const model = m.build(input([win("0xa", 1, 0), minimized("0xm", 1, 3)], [space(1)]));
  const three = model.entries.find((e) => e.id === 3);
  assert.deepEqual(three.windows.map((w) => [w.address, w.kind, w.workspace]), [["0xm", "minimized", 3]]);
});

test("a minimized window whose workspace is gone still gets its entry, if the workspace is in this monitor's block", () => {
  const model = m.build(input([minimized("0xm", 1, 8)], [space(1)]));
  assert.deepEqual(ids(model), [1, 2, 3, 4, 5, 8]);
  assert.equal(model.entries[5].windows.length, 1);
});

test("a minimized window from another monitor's block is left out; one with no tag shows under the active workspace", () => {
  const model = m.build(input([minimized("0xm", 0, 14), minimized("0xn", 1, null)], [space(1)], { activeId: 2 }));
  assert.equal(model.windowCount, 1);
  assert.deepEqual(model.entries.find((e) => e.id === 2).windows.map((w) => w.address), ["0xn"]);
});

test("the scratchpad is the last entry, labelled S, and only exists while it holds a window", () => {
  const none = m.build(input([win("0xa", 1, 0)], [space(1)]));
  assert.ok(!none.entries.some((e) => e.kind === "scratch"));
  const pad = win("0xs", -99, 1, { workspace: { id: -99, name: "special:scratchpad" } });
  const model = m.build(input([win("0xa", 1, 0), pad], [space(1), space(-1337, "A", "mail")]));
  const last = model.entries[model.entries.length - 1];
  assert.deepEqual([last.kind, last.label, last.windows[0].kind], ["scratch", "S", "scratchpad"]);
});

test("windows hidden by other special workspaces (Show desktop) are left out", () => {
  const model = m.build(input([win("0xa", 1, 0), win("0xd", -97, 1, { workspace: { id: -97, name: "special:showdesktop0" } })], [space(1)]));
  assert.equal(model.windowCount, 1);
});

test("the active entry is marked and indexed; a window of a named workspace is grouped under it", () => {
  const model = m.build(input([win("0xn", -1337, 0, { workspace: { id: -1337, name: "mail" } })], [space(1), space(2), space(-1337, "A", "mail")], { activeId: 2 }));
  assert.equal(model.activeIndex, 1);
  assert.ok(model.entries[1].active);
  assert.deepEqual(model.entries.find((e) => e.id === -1337).windows.map((w) => w.address), ["0xn"]);
});

test("start: the active workspace's most recent window, or the strip when it is empty", () => {
  const model = m.build(input([win("0xa", 2, 0)], [space(1), space(2)], { activeId: 2 }));
  assert.deepEqual(m.start(model), { zone: "grid", ws: 1, win: 0 });
  const empty = m.build(input([win("0xa", 2, 0)], [space(1), space(2)], { activeId: 1 }));
  assert.deepEqual(m.start(empty), { zone: "strip", ws: 0, win: 0 });
});

const grid = (counts, active = 0) => m.build(input(
  counts.flatMap((n, i) => Array.from({ length: n }, (_, k) => win("0x" + i + k, i + 1, k))), [], { activeId: active + 1 }));

test("grid: left and right wrap, up and down move a row and stop at the ends, down from the last row goes to the strip", () => {
  const model = grid([7]);
  const at = (win) => ({ zone: "grid", ws: 0, win });
  assert.equal(m.move(model, at(0), "left", 3).win, 6);
  assert.equal(m.move(model, at(6), "right", 3).win, 0);
  assert.equal(m.move(model, at(1), "down", 3).win, 4);
  assert.equal(m.move(model, at(4), "down", 3).win, 6);          // short last row: lands on the last tile
  assert.equal(m.move(model, at(4), "up", 3).win, 1);
  assert.equal(m.move(model, at(1), "up", 3).win, 1);
  assert.equal(m.move(model, at(6), "down", 3).zone, "strip");
  assert.equal(m.move(model, at(2), "down", 1).win, 3);
  assert.equal(m.move(model, at(3), "home", 3).win, 0);
  assert.equal(m.move(model, at(3), "end", 3).win, 6);
});

test("tab swaps grid and strip; an empty workspace cannot be entered; up from the strip returns", () => {
  const model = grid([2, 0, 3]);
  assert.deepEqual(m.move(model, { zone: "grid", ws: 0, win: 1 }, "tab", 2), { zone: "strip", ws: 0, win: 1 });
  assert.deepEqual(m.move(model, { zone: "strip", ws: 0, win: 1 }, "backtab", 2), { zone: "grid", ws: 0, win: 1 });
  assert.deepEqual(m.move(model, { zone: "strip", ws: 1, win: 0 }, "tab", 2), { zone: "strip", ws: 1, win: 0 });
  assert.deepEqual(m.move(model, { zone: "strip", ws: 0, win: 0 }, "up", 2), { zone: "grid", ws: 0, win: 0 });
  assert.deepEqual(m.move(model, { zone: "grid", ws: 1, win: 0 }, "left", 2).zone, "strip");
});

test("strip: left and right pick the neighbouring workspace without wrapping and show its first window", () => {
  const model = grid([2, 2, 2]);
  const last = model.entries.length - 1;
  assert.deepEqual(m.move(model, { zone: "strip", ws: 0, win: 1 }, "right", 2), { zone: "strip", ws: 1, win: 0 });
  assert.deepEqual(m.move(model, { zone: "strip", ws: 0, win: 0 }, "left", 2).ws, 0);
  assert.deepEqual(m.move(model, { zone: "strip", ws: last, win: 0 }, "right", 2).ws, last);
  assert.deepEqual(m.move(model, { zone: "strip", ws: 2, win: 0 }, "home", 2).ws, 0);
  assert.deepEqual(m.move(model, { zone: "strip", ws: 0, win: 0 }, "end", 2).ws, last);
  assert.deepEqual(m.move(model, { zone: "strip", ws: 0, win: 0 }, "down", 2), { zone: "strip", ws: 0, win: 0 });
});

test("showWorkspace (a hover) keeps the zone and clamps", () => {
  const model = grid([1, 1]);
  assert.deepEqual(m.showWorkspace(model, { zone: "grid", ws: 0, win: 0 }, 1), { zone: "grid", ws: 1, win: 0 });
  assert.equal(m.showWorkspace(model, { zone: "grid", ws: 0, win: 0 }, 99).ws, model.entries.length - 1);
  assert.equal(m.showWorkspace(model, { zone: "grid", ws: 1, win: 0 }, -3).ws, 0);
});

test("pick: a window in the grid, a workspace on the strip, nothing from an empty grid", () => {
  const model = grid([2, 0]);
  assert.equal(m.pick(model, { zone: "grid", ws: 0, win: 1 }).window.address, "0x01");
  assert.deepEqual(m.pick(model, { zone: "strip", ws: 1, win: 0 }).type, "workspace");
  assert.equal(m.pick(model, { zone: "grid", ws: 1, win: 0 }), null);
  assert.equal(m.pick(model, { zone: "grid", ws: 99, win: 0 }), null);
});

test("layoutTiles: one window is one big tile, capped at maxWidth, centred", () => {
  const l = m.layoutTiles(1, 1200, 700, { maxWidth: 520, footer: 32 });
  assert.equal(l.columns, 1);
  assert.equal(l.tileWidth, 520);
  assert.equal(l.tiles[0].x, 340);
  assert.ok(l.tiles[0].y > 0);
});

test("layoutTiles: tiles never leave the area when they fit, and more windows give smaller tiles", () => {
  let previous = Infinity;
  for (const n of [1, 2, 3, 4, 6, 9, 12, 16]) {
    const l = m.layoutTiles(n, 1200, 600, { gap: 12, footer: 32, maxWidth: 2000, minWidth: 100 });
    assert.ok(l.tileWidth <= previous, "n=" + n);
    previous = l.tileWidth;
    for (const t of l.tiles) {
      assert.ok(t.x >= 0 && t.x + l.tileWidth <= 1200, "x n=" + n);
      assert.ok(t.y >= 0 && t.y + l.tileHeight <= 600, "y n=" + n);
    }
    assert.equal(l.tiles.length, n);
  }
});

test("layoutTiles: the last short row is centred", () => {
  const l = m.layoutTiles(5, 1000, 1000, { gap: 10, footer: 20, maxWidth: 300, minWidth: 100 });
  assert.equal(l.columns, 3);
  const row = l.tiles.slice(3);
  const used = 2 * l.tileWidth + 10;
  assert.equal(row[0].x, Math.floor((1000 - used) / 2));
});

test("layoutTiles: too many windows to fit at minWidth scroll: the content is taller than the area", () => {
  const l = m.layoutTiles(60, 1000, 400, { gap: 10, footer: 20, minWidth: 140, maxWidth: 520 });
  assert.equal(l.tileWidth, 140);
  assert.ok(l.height > 400);
  assert.equal(l.columns, Math.floor((1000 + 10) / 150));
  assert.equal(l.tiles[0].y, 0);
});

test("layoutTiles: nothing to lay out, or no room", () => {
  assert.equal(m.layoutTiles(0, 1000, 500).tiles.length, 0);
  assert.equal(m.layoutTiles(3, 0, 500).columns, 0);
});

test("focusPlan: a visible window is focused (Hyprland switches to its workspace); a floating one is raised", () => {
  const entry = { id: 2, kind: "workspace" };
  assert.deepEqual(m.focusPlan({ address: "0xA1", kind: "visible", floating: false }, entry, 1), [{ op: "focus", address: "0xa1" }]);
  const steps = m.focusPlan({ address: "0xa1", kind: "visible", floating: true }, entry, 1);
  assert.deepEqual(steps.map((s) => s.op), ["focus", "raise"]);
});

test("focusPlan: a minimized window comes back to the workspace it is shown under, without animation, then is focused", () => {
  const steps = m.focusPlan({ address: "0xa1", kind: "minimized", floating: false }, { id: 3 }, 1);
  assert.deepEqual(steps.map((s) => s.op), ["animation", "move", "unsetAnimation", "focus"]);
  assert.equal(steps[1].workspace, 3);
  const under = m.focusPlan({ address: "0xa1", kind: "minimized" }, { id: -1337 }, 4);
  assert.equal(under[1].workspace, 4);
});

test("focusPlan: a scratchpad window is only focused; a bad address makes no plan", () => {
  assert.deepEqual(m.focusPlan({ address: "0xa1", kind: "scratchpad" }, { id: 0 }, 1).map((s) => s.op), ["focus"]);
  assert.deepEqual(m.focusPlan({ address: '0x1" }) os.exit() --', kind: "visible" }, { id: 1 }, 1), []);
  assert.deepEqual(m.focusPlan(null, null, 1), []);
});

test("workspacePlan: a number, a safe name, nothing for the scratchpad or an odd name", () => {
  assert.deepEqual(m.workspacePlan({ kind: "workspace", id: 13 }), [{ op: "workspace", target: "13" }]);
  assert.deepEqual(m.workspacePlan({ kind: "workspace", id: -1337, name: "mail 2" }), [{ op: "workspace", target: "name:mail 2" }]);
  assert.deepEqual(m.workspacePlan({ kind: "workspace", id: -1337, name: 'x" })' }), []);
  assert.deepEqual(m.workspacePlan({ kind: "scratch", id: 0 }), []);
  assert.deepEqual(m.workspacePlan(null), []);
});

test("dispatchOf: the Lua each step runs", () => {
  assert.equal(m.dispatchOf({ op: "focus", address: "0xa1" }), 'hl.dsp.focus({ window = "address:0xa1" })');
  assert.equal(m.dispatchOf({ op: "raise", address: "0xa1" }), 'hl.dsp.window.alter_zorder({ mode = "top", window = "address:0xa1" })');
  assert.equal(m.dispatchOf({ op: "move", address: "0xa1", workspace: 3 }), 'hl.dsp.window.move({ workspace = "3", window = "address:0xa1" })');
  assert.equal(m.dispatchOf({ op: "animation", address: "0xa1", value: "1" }), 'hl.dsp.window.set_prop({ prop = "no_anim", value = "1", window = "address:0xa1" })');
  assert.equal(m.dispatchOf({ op: "workspace", target: "13" }), 'hl.dsp.focus({ workspace = "13" })');
  assert.equal(m.dispatchOf({ op: "unsetAnimation", address: "0xa1" }), null);
});

test("layoutTiles: padding is inside the tile; the picture keeps its aspect", () => {
  const l = m.layoutTiles(4, 1200, 700, { gap: 10, footer: 30, padding: 6, aspect: 2, maxWidth: 2000 });
  assert.equal(l.pictureWidth, l.tileWidth - 12);
  assert.equal(l.pictureHeight, Math.round(l.pictureWidth / 2));
  assert.equal(l.tileHeight, l.pictureHeight + 30 + 12);
  for (const t of l.tiles) assert.ok(t.y + l.tileHeight <= 700 && t.x + l.tileWidth <= 1200);
});
