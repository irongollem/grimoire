// The Label tool along a line (#1465, `layers.labels`): click point to point, Enter or a double-click ends the run,
// Esc drops it. A click on a name already there picks it up: the slip edits its text, size and whether players see
// it, and its points are handles to drag.
//
// One undo step per gesture, by the Light tool's pattern: a press stays open until release, and an edit from the slip
// stays open until the field lets go (`commit`). Every other gesture commits what is open first.

import { ref, type Ref } from "vue";
import { layoutLineLabel } from "@/cartographer/lib/lineLabel";
import type { CellPoint } from "@/cartographer/lib/wallPick";
import type { DungeonMapLayers, LineLabel } from "@/types/dungeonMap.types";

export type LineLabelPatch = Partial<Pick<LineLabel, "text" | "size" | "players">>;

export interface LineLabelToolOptions {
  layers: Ref<DungeonMapLayers>;
  /** What the next name is made with; the slip writes both, and a picked name's edits follow into them. */
  size: Ref<number>;
  players: Ref<boolean>;
  snapshotStr: () => string;
  pushCommand: (before: string, after: string) => void;
  markDirty: () => void;
}

/** How near (cells) a press must be to a handle to take it, and to a name to pick it up. */
const HANDLE_REACH = 0.3;
const PICK_REACH = 0.3;
/** Two clicks closer than this are one: the second half of a double-click. */
const SAME_POINT = 0.2;
/** A letter's width as a share of its height, near enough for a hit test (no canvas to measure with here). */
const LETTER_SHARE = 0.6;

const distance = (a: CellPoint, b: CellPoint): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

function distanceToSegment(p: CellPoint, a: CellPoint, b: CellPoint): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const length = vx * vx + vy * vy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / length));
  return distance(p, [a[0] + vx * t, a[1] + vy * t]);
}

/** How far `p` is from a name: from the line it was drawn along, or from the letters, which round its corners. */
function distanceToLabel(p: CellPoint, label: LineLabel): number {
  const glyphs = layoutLineLabel((t, size) => Array.from(t).length * size * LETTER_SHARE, label.text, label.path, label.size)?.glyphs ?? [];
  let best = Infinity;
  for (let i = 0; i + 1 < label.path.length; i++) best = Math.min(best, distanceToSegment(p, label.path[i], label.path[i + 1]));
  for (const g of glyphs) best = Math.min(best, distance(p, [g.x, g.y]));
  return best;
}

interface Press {
  id: string;
  index: number;
  before: string;
  origin: CellPoint;
  moved: boolean;
}

export function useLineLabelTool(opts: LineLabelToolOptions) {
  const { layers, size, players, snapshotStr, pushCommand, markDirty } = opts;

  /** The points of the run in progress. */
  const run = ref<CellPoint[]>([]);
  const hover = ref<CellPoint | null>(null);
  const selectedId = ref<string | null>(null);
  let press: Press | null = null;
  /** The last press added a point to the run, so a pinch that follows takes it back. */
  let pointPressed = false;
  /** The map as it was before the slip's edit that is still open. */
  let editBefore: string | null = null;

  function labelAt(frac: CellPoint): string | null {
    let found: string | null = null;
    let best = Infinity;
    for (const [id, label] of Object.entries(layers.value.labels)) {
      const d = distanceToLabel(frac, label);
      if (d <= Math.max(PICK_REACH, label.size / 2) && d <= best) {
        found = id;
        best = d;
      }
    }
    return found;
  }

  function remove(id: string): void {
    const next = { ...layers.value.labels };
    delete next[id];
    layers.value.labels = next;
    markDirty();
  }

  /** Ends the slip's open edit as one undo step. */
  function commit(): void {
    const before = editBefore;
    editBefore = null;
    if (before === null) return;
    const after = snapshotStr();
    if (before !== after) pushCommand(before, after);
  }

  /** Lets go of the picked name. One with no words shows nothing on the map, so it goes. */
  function deselect(): void {
    commit();
    const id = selectedId.value;
    selectedId.value = null;
    if (id && layers.value.labels[id]?.text.trim() === "") remove(id);
  }

  function onPointerDown(frac: CellPoint): void {
    onPointerUp();
    commit();
    pointPressed = false;
    if (run.value.length === 0) {
      const selected = selectedId.value ? layers.value.labels[selectedId.value] : undefined;
      const index = selected ? selected.path.findIndex((point) => distance(point, frac) <= HANDLE_REACH) : -1;
      if (selected && index >= 0) {
        press = { id: selectedId.value!, index, before: snapshotStr(), origin: selected.path[index], moved: false };
        return;
      }
      const hit = labelAt(frac);
      if (hit !== selectedId.value) deselect();
      if (hit) {
        selectedId.value = hit;
        return;
      }
      deselect();
    }
    const last = run.value.at(-1);
    if (last && distance(last, frac) < SAME_POINT) return;
    run.value = [...run.value, frac];
    pointPressed = true;
  }

  function movePoint(id: string, index: number, to: CellPoint): void {
    const label = layers.value.labels[id];
    if (!label) return;
    layers.value.labels[id] = { ...label, path: label.path.map((point, i) => (i === index ? to : point)) };
  }

  function onPointerMove(frac: CellPoint): void {
    hover.value = frac;
    if (!press || distance(frac, layers.value.labels[press.id]?.path[press.index] ?? frac) === 0) return;
    movePoint(press.id, press.index, frac);
    press.moved = true;
  }

  function onPointerUp(): void {
    const done = press?.moved ? press : null;
    press = null;
    if (!done) return;
    markDirty();
    pushCommand(done.before, snapshotStr());
  }

  function isHolding(): boolean {
    return press !== null;
  }

  /** A second finger landed: the dragged point goes back, a point just put down is taken up again. */
  function cancelGesture(): void {
    if (press?.moved) movePoint(press.id, press.index, press.origin);
    press = null;
    if (pointPressed) run.value = run.value.slice(0, -1);
    pointPressed = false;
  }

  /** Ends the run as a name with no words yet, picked so the slip takes them. One point is just thrown away. */
  function finish(): boolean {
    const path = run.value;
    run.value = [];
    pointPressed = false;
    if (path.length < 2) return false;
    const before = snapshotStr();
    const id = crypto.randomUUID();
    layers.value.labels[id] = { text: "", path: path.map(([x, y]) => [x, y]), size: size.value, players: players.value };
    selectedId.value = id;
    markDirty();
    pushCommand(before, snapshotStr());
    return true;
  }

  function abandon(): void {
    run.value = [];
    pointPressed = false;
  }

  /** The slip changed something: the picked name, and what the next one is made with. `commit` files the step. */
  function edit(patch: LineLabelPatch): void {
    if (patch.size !== undefined) size.value = patch.size;
    if (patch.players !== undefined) players.value = patch.players;
    const id = selectedId.value;
    const label = id ? layers.value.labels[id] : undefined;
    if (!id || !label) return;
    editBefore ??= snapshotStr();
    layers.value.labels[id] = { ...label, ...patch };
    markDirty();
  }

  function deleteSelected(): boolean {
    commit();
    const id = selectedId.value;
    if (!id || !layers.value.labels[id]) return false;
    const before = snapshotStr();
    selectedId.value = null;
    remove(id);
    pushCommand(before, snapshotStr());
    return true;
  }

  /** The Eraser's hit: inside its stroke, whose own snapshot is the undo step. */
  function eraseAt(frac: CellPoint): boolean {
    const id = labelAt(frac);
    if (!id) return false;
    if (id === selectedId.value) selectedId.value = null;
    remove(id);
    return true;
  }

  /** Leaving the tool or the mode: an unfinished run is dropped and nothing stays picked. */
  function leave(): void {
    onPointerUp();
    abandon();
    hover.value = null;
    deselect();
  }

  /** Undo and redo can take the picked name away. */
  function dropStaleSelection(): void {
    if (selectedId.value && !layers.value.labels[selectedId.value]) {
      selectedId.value = null;
      editBefore = null;
    }
  }

  return {
    run, hover, selectedId, onPointerDown, onPointerMove, onPointerUp, isHolding, cancelGesture,
    finish, abandon, deselect, edit, commit, deleteSelected, eraseAt, leave, dropStaleSelection,
  };
}
