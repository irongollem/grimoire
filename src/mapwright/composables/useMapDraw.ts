/*
 * The Roll a map screen's hand drawing (#1456 decision 12): roads, walls, bridges and districts. Tap points or
 * drag a line; tap a drawn thing to select it, drag its points to move them; Undo and Delete. A closed shape
 * finishes on its first point. Nothing is stored here: an edit goes out through `commit`, and undo is a history of
 * this session only. The rules are `lib/draw/drawnEdit.ts`.
 */
import { computed, ref, shallowRef } from "vue";
import {
  distance,
  featureAt,
  featuresOf,
  fitDrawn,
  pointsOf,
  refusalOf,
  rounded,
  vertexAt,
  withFeature,
  withPoints,
  withoutFeature,
  type DrawKind,
  type DrawRefusal,
  type DrawnFeature,
  type WaterAreas,
} from "@/mapwright/lib/draw/drawnEdit";
import { MAX_DRAWN_POINTS } from "@/mapwright/public/drawnLimits";
import type { Drawn, DrawnRoadClass, DrawnWallKind, Point } from "@/mapwright/public/types";

export interface MapDrawInputs {
  drawn: () => Drawn | undefined;
  water: () => WaterAreas;
  /** Takes the whole next drawing; `drawn` must answer with it straight away. */
  commit: (next: Drawn | undefined) => void;
  newId: () => string;
}

type Gesture =
  | { type: "draw"; from: Point; slop: number; raw: Point[]; dragged: boolean }
  | { type: "move"; from: Point; slop: number; feature: DrawnFeature; vertex: number; at: Point; dragged: boolean };

export function useMapDraw(inputs: MapDrawInputs) {
  const active = ref(false);
  const chosenKind = ref<DrawKind>("road");
  const chosenClass = ref<DrawnRoadClass>("street");
  const chosenWall = ref<DrawnWallKind>("stone");
  const chosenClosed = ref(true);
  const chosenName = ref("");
  const picked = ref<string | null>(null);
  const refused = ref<DrawRefusal | null>(null);
  /** The points put down for the thing being drawn. */
  const points = shallowRef<Point[]>([]);
  const gesture = shallowRef<Gesture | null>(null);
  const history = shallowRef<(Drawn | undefined)[]>([]);

  const selected = computed(
    () => featuresOf(inputs.drawn()).find((f) => `${f.type}:${f.id}` === picked.value) ?? null,
  );

  /** Drops what is half drawn. */
  function cancel(): void {
    gesture.value = null;
    points.value = [];
  }

  const on = computed<boolean>({
    get: () => active.value,
    set: (next) => {
      active.value = next;
      if (!next) {
        cancel();
        refused.value = null;
      }
    },
  });

  function apply(next: Drawn | undefined): void {
    history.value = [...history.value, inputs.drawn()];
    inputs.commit(next);
  }

  /** Writes a feature if the rules allow; says why when they do not. */
  function put(feature: DrawnFeature): boolean {
    refused.value = refusalOf(feature, inputs.drawn(), inputs.water());
    if (refused.value) return false;
    apply(withFeature(inputs.drawn(), feature));
    return true;
  }

  const closedShape = () => chosenKind.value === "district" || (chosenKind.value === "wall" && chosenClosed.value);

  function featureFrom(line: Point[]): DrawnFeature {
    const id = inputs.newId();
    switch (chosenKind.value) {
      case "road":
        return { type: "road", id, class: chosenClass.value, points: line };
      case "wall":
        return { type: "wall", id, kind: chosenWall.value, closed: chosenClosed.value, points: line };
      case "bridge":
        return { type: "bridge", id, from: line[0], to: line[line.length - 1] };
      case "district":
        return { type: "district", id, name: chosenName.value.trim(), ring: line };
    }
  }

  /** Makes the thing from the points put down. They stay on a refusal the DM can put right. */
  function finish(): void {
    if (!points.value.length) return;
    const feature = featureFrom(points.value);
    if (!put(feature)) {
      // A bridge is only its two points: a refused one is drawn again.
      if (chosenKind.value === "bridge") points.value = [];
      return;
    }
    points.value = [];
    picked.value = `${feature.type}:${feature.id}`;
    if (feature.type === "district") chosenName.value = "";
  }

  function begin(point: Point, options: { tapSlopMetres: number }): void {
    if (!active.value || gesture.value) return;
    refused.value = null;
    const slop = options.tapSlopMetres;
    const held = points.value.length ? null : selected.value;
    const vertex = held ? vertexAt(held, point, slop * 2) : -1;
    gesture.value =
      held && vertex >= 0
        ? { type: "move", from: point, slop, feature: held, vertex, at: point, dragged: false }
        : { type: "draw", from: point, slop, raw: [point], dragged: false };
  }

  function to(point: Point): void {
    const current = gesture.value;
    if (!current) return;
    // Once past the slop it stays a drag, even if the pointer comes back to where it started.
    const dragged = current.dragged || distance(point, current.from) >= current.slop;
    gesture.value =
      current.type === "move"
        ? { ...current, at: point, dragged }
        : { ...current, raw: [...current.raw, point], dragged };
  }

  /** A tap: with points down it adds one or finishes; otherwise it picks, lets go, or starts. */
  function tap(at: Point, slop: number): void {
    const line = points.value;
    if (!line.length) {
      const hit = featureAt(inputs.drawn(), at, slop);
      if (hit || selected.value) {
        picked.value = hit ? `${hit.type}:${hit.id}` : null;
        return;
      }
      points.value = [rounded(at)];
      return;
    }
    const near = (p: Point) => distance(p, at) <= slop;
    if (closedShape() && near(line[0])) {
      // Two points make no shape, so a tap back on the start is left for Done to refuse.
      if (line.length >= 3) finish();
      return;
    }
    if (near(line[line.length - 1])) {
      if (!closedShape()) finish();
      return;
    }
    if (line.length >= MAX_DRAWN_POINTS) {
      refused.value = "tooManyPoints";
      return;
    }
    points.value = [...line, rounded(at)];
    if (chosenKind.value === "bridge") finish();
  }

  function end(): void {
    const done = gesture.value;
    if (!done) return;
    gesture.value = null;
    if (done.type === "move") {
      // A tap on a point of the selected thing keeps it selected.
      if (!done.dragged) return;
      const next = pointsOf(done.feature).map((p, i) => (i === done.vertex ? rounded(done.at) : p));
      put(withPoints(done.feature, next));
      return;
    }
    if (!done.dragged) {
      tap(done.from, done.slop);
      return;
    }
    const drawnLine = chosenKind.value === "bridge" ? [done.raw[0], done.raw[done.raw.length - 1]].map(rounded) : fitDrawn(done.raw, done.slop);
    // A ring is often drawn back onto its start; the closing edge is already there.
    const last = drawnLine[drawnLine.length - 1];
    if (closedShape() && drawnLine.length > 3 && distance(last, drawnLine[0]) <= done.slop) {
      drawnLine.pop();
    }
    picked.value = null;
    // A drag over points already tapped carries the line on; on its own it is the whole thing.
    const carried = points.value.length > 0;
    points.value = [...points.value, ...drawnLine];
    if (!carried || chosenKind.value === "bridge") finish();
  }

  function undo(): void {
    refused.value = null;
    if (points.value.length) {
      points.value = points.value.slice(0, -1);
      return;
    }
    if (!history.value.length) return;
    const previous = history.value[history.value.length - 1];
    history.value = history.value.slice(0, -1);
    inputs.commit(previous);
  }

  /** Deletes the selected feature. */
  function remove(): void {
    const feature = selected.value;
    if (!feature) return;
    cancel();
    refused.value = null;
    apply(withoutFeature(inputs.drawn(), feature));
    picked.value = null;
  }

  function reset(): void {
    cancel();
    history.value = [];
    picked.value = null;
    refused.value = null;
    chosenName.value = "";
  }

  // The choices show and edit the selected thing when there is one; otherwise they set what is drawn next.
  const kind = computed<DrawKind>({
    get: () => selected.value?.type ?? chosenKind.value,
    set: (next) => {
      if (next === kind.value) return;
      cancel();
      picked.value = null;
      refused.value = null;
      chosenKind.value = next;
    },
  });
  const roadClass = computed<DrawnRoadClass>({
    get: () => (selected.value?.type === "road" ? selected.value.class : chosenClass.value),
    set: (next) => {
      chosenClass.value = next;
      if (selected.value?.type === "road") put({ ...selected.value, class: next });
    },
  });
  const wallKind = computed<DrawnWallKind>({
    get: () => (selected.value?.type === "wall" ? selected.value.kind : chosenWall.value),
    set: (next) => {
      chosenWall.value = next;
      if (selected.value?.type === "wall") put({ ...selected.value, kind: next });
    },
  });
  const wallClosed = computed<boolean>({
    get: () => (selected.value?.type === "wall" ? selected.value.closed : chosenClosed.value),
    set: (next) => {
      chosenClosed.value = next;
      if (selected.value?.type === "wall") put({ ...selected.value, closed: next });
    },
  });
  const name = computed(() => (selected.value?.type === "district" ? selected.value.name : chosenName.value));
  /** Renames the selected district, or names the next one. An emptied name leaves the old one standing. */
  function rename(next: string): void {
    const district = selected.value;
    if (district?.type !== "district") {
      chosenName.value = next;
      if (refused.value === "noName") refused.value = null;
      return;
    }
    if (next.trim() !== district.name) put({ ...district, name: next.trim() });
  }

  /** What the overlay shows of work in hand: the line being put down or dragged, and a point being moved. */
  const draft = computed(() => {
    const held = gesture.value;
    const dragging = held?.type === "draw" && held.dragged ? held.raw : [];
    const line = [...points.value, ...dragging];
    return line.length ? { kind: chosenKind.value, points: line, closed: closedShape() } : null;
  });
  /** The features as they would be if the point in hand were let go here. */
  const shown = computed(() => {
    const held = gesture.value;
    const all = featuresOf(inputs.drawn());
    if (held?.type !== "move" || !held.dragged) return all;
    return all.map((f) =>
      f.type === held.feature.type && f.id === held.feature.id
        ? withPoints(f, pointsOf(f).map((p, i) => (i === held.vertex ? held.at : p)))
        : f,
    );
  });

  return {
    /** Whether the tool is out. Putting it away drops what is half drawn. */
    on,
    kind,
    roadClass,
    wallKind,
    wallClosed,
    name,
    rename,
    selected,
    draft,
    shown,
    refused,
    /** A line, ring or district under way that Done would finish. */
    canFinish: computed(() => points.value.length >= (closedShape() ? 3 : 2)),
    canUndo: computed(() => points.value.length > 0 || history.value.length > 0),
    begin,
    to,
    end,
    finish,
    cancel,
    undo,
    remove,
    reset,
  };
}

export type MapDraw = ReturnType<typeof useMapDraw>;
