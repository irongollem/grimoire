import { describe, expect, it } from "vitest";
import { shallowRef } from "vue";
import { useMapDraw } from "@/mapwright/composables/useMapDraw";
import type { WaterAreas } from "@/mapwright/lib/draw/drawnEdit";
import type { Drawn, Point } from "@/mapwright/public/types";

const river: WaterAreas = [[[[-20, -500], [20, -500], [20, 500], [-20, 500], [-20, -500]]]];

function session() {
  const drawn = shallowRef<Drawn | undefined>();
  let ids = 0;
  const draw = useMapDraw({
    drawn: () => drawn.value,
    water: () => river,
    commit: (next) => (drawn.value = next),
    newId: () => `f${++ids}`,
  });
  draw.on.value = true;
  const tap = (...at: Point) => {
    draw.begin(at, { tapSlopMetres: 5 });
    draw.end();
  };
  const drag = (...path: Point[]) => {
    draw.begin(path[0], { tapSlopMetres: 5 });
    path.slice(1).forEach((p) => draw.to(p));
    draw.end();
  };
  return { draw, drawn, tap, drag };
}

describe("useMapDraw", () => {
  it("takes no gesture while the tool is away, and drops the line in hand when it is put down", () => {
    const { draw, tap } = session();
    tap(100, 0);
    draw.on.value = false;
    expect(draw.draft.value).toBeNull();
    tap(100, 0);
    expect(draw.draft.value).toBeNull();
  });

  it("makes a road of tapped points on Done, with the chosen class", () => {
    const { draw, drawn, tap } = session();
    draw.roadClass.value = "trail";
    tap(100, 0);
    expect(draw.canFinish.value).toBe(false);
    tap(200, 0);
    tap(300, 50);
    expect(drawn.value).toBeUndefined();
    draw.finish();
    expect(drawn.value?.roads).toEqual([{ id: "f1", class: "trail", points: [[100, 0], [200, 0], [300, 50]] }]);
    expect(draw.draft.value).toBeNull();
    expect(draw.selected.value?.id).toBe("f1");
  });

  it("ends an open line on a second tap on its last point, and adds no point there", () => {
    const { drawn, tap } = session();
    tap(100, 0);
    tap(200, 0);
    tap(201, 1);
    expect(drawn.value?.roads[0].points).toEqual([[100, 0], [200, 0]]);
  });

  it("closes a wall on its first point, and not before it has three", () => {
    const { draw, drawn, tap } = session();
    draw.kind.value = "wall";
    tap(100, 0);
    tap(200, 0);
    tap(100, 0);
    expect(drawn.value).toBeUndefined();
    expect(draw.draft.value?.points).toHaveLength(2);
    tap(200, 100);
    tap(101, 1);
    expect(drawn.value?.walls).toEqual([{ id: "f1", kind: "stone", closed: true, points: [[100, 0], [200, 0], [200, 100]] }]);
  });

  it("leaves a closed shape open on a second tap on its last point", () => {
    const { draw, drawn, tap } = session();
    draw.kind.value = "wall";
    tap(100, 0);
    tap(200, 0);
    tap(200, 100);
    tap(200, 100);
    expect(drawn.value).toBeUndefined();
    expect(draw.draft.value?.points).toHaveLength(3);
  });

  it("makes one feature of a drag, a ring losing the point it was brought back to", () => {
    const { draw, drawn, drag } = session();
    draw.kind.value = "wall";
    drag([100, 0], [200, 0], [200, 100], [100, 100], [101, 2]);
    expect(drawn.value?.walls[0].points).toEqual([[100, 0], [200, 0], [200, 100], [100, 100]]);
  });

  it("carries a tapped line on with a drag, without finishing it", () => {
    const { draw, drawn, tap, drag } = session();
    tap(100, 0);
    drag([150, 0], [200, 60]);
    expect(drawn.value).toBeUndefined();
    expect(draw.draft.value?.points).toEqual([[100, 0], [150, 0], [200, 60]]);
  });

  it("bridges the river in two taps, and refuses one that crosses no water", () => {
    const { draw, drawn, tap } = session();
    draw.kind.value = "bridge";
    tap(40, 0);
    tap(90, 0);
    expect(drawn.value).toBeUndefined();
    expect(draw.refused.value).toBe("bridgeDry");
    expect(draw.draft.value).toBeNull();
    tap(-30, 0);
    tap(30, 0);
    expect(drawn.value?.bridges).toEqual([{ id: "f2", from: [-30, 0], to: [30, 0] }]);
  });

  it("keeps a district's ring until it has a name, and saves the name trimmed", () => {
    const { draw, drawn, drag } = session();
    draw.kind.value = "district";
    drag([100, 0], [200, 0], [200, 100]);
    expect(draw.refused.value).toBe("noName");
    expect(draw.draft.value?.points).toHaveLength(3);
    draw.rename("  Old Docks ");
    draw.finish();
    expect(drawn.value?.districts[0].name).toBe("Old Docks");
    expect(draw.name.value).toBe("Old Docks");
  });

  it("renames the chosen district, but never to nothing", () => {
    const { draw, drawn, drag } = session();
    draw.kind.value = "district";
    draw.rename("Docks");
    drag([100, 0], [200, 0], [200, 100]);
    draw.rename("   ");
    expect(drawn.value?.districts[0].name).toBe("Docks");
    draw.rename(" Fishmarket ");
    expect(drawn.value?.districts[0].name).toBe("Fishmarket");
    // The same name again is no step to undo.
    draw.rename("Fishmarket");
    draw.undo();
    expect(drawn.value?.districts[0].name).toBe("Docks");
    // The box for the next one is empty again.
    draw.kind.value = "road";
    draw.kind.value = "district";
    expect(draw.name.value).toBe("");
  });

  /** A road from (100, 0) to (200, 0), let go of. */
  function withRoad() {
    const made = session();
    made.drag([100, 0], [200, 0]);
    made.tap(400, 400);
    return made;
  }

  it("selects on a tap, lets go on bare ground without starting a line, and deletes", () => {
    const { draw, drawn, tap } = withRoad();
    expect(draw.selected.value).toBeNull();
    expect(draw.draft.value).toBeNull();
    tap(150, 2);
    expect(draw.selected.value?.type).toBe("road");
    draw.remove();
    expect(drawn.value).toBeUndefined();
    draw.undo();
    expect(drawn.value?.roads).toHaveLength(1);
  });

  it("moves a point of the chosen thing by dragging it, and shows it move", () => {
    const { draw, drawn, tap } = withRoad();
    tap(150, 0);
    draw.begin([200, 0], { tapSlopMetres: 5 });
    draw.to([250, 80]);
    expect(draw.shown.value[0]).toMatchObject({ points: [[100, 0], [250, 80]] });
    expect(drawn.value?.roads[0].points[1]).toEqual([200, 0]);
    draw.end();
    expect(drawn.value?.roads[0].points).toEqual([[100, 0], [250, 80]]);
  });

  it("does not nudge a point that was only tapped", () => {
    const { draw, drawn, tap } = withRoad();
    tap(150, 0);
    tap(203, 2);
    expect(drawn.value?.roads[0].points[1]).toEqual([200, 0]);
    expect(draw.selected.value?.type).toBe("road");
  });

  it("leaves a thing that is not chosen where it is: a drag from its end draws a new line", () => {
    const { drawn, drag } = withRoad();
    drag([200, 0], [250, 80]);
    expect(drawn.value?.roads).toHaveLength(2);
    expect(drawn.value?.roads[0].points).toEqual([[100, 0], [200, 0]]);
  });

  it("will not move a bridge's end into the water", () => {
    const { draw, drawn, tap } = session();
    draw.kind.value = "bridge";
    tap(-30, 0);
    tap(30, 0);
    draw.begin([30, 0], { tapSlopMetres: 5 });
    draw.to([0, 0]);
    draw.end();
    expect(draw.refused.value).toBe("bridgeBank");
    expect(drawn.value?.bridges[0].to).toEqual([30, 0]);
  });

  it("changes the chosen road's class and leaves the others", () => {
    const { draw, drawn, tap, drag } = withRoad();
    drag([100, 100], [200, 100]);
    tap(400, 400);
    tap(150, 0);
    draw.roadClass.value = "avenue";
    expect(drawn.value?.roads.map((r) => r.class)).toEqual(["avenue", "street"]);
  });

  it("undoes a point at a time while a line is under way, then whole steps", () => {
    const { draw, drawn, tap } = withRoad();
    tap(100, 100);
    tap(200, 100);
    draw.undo();
    expect(draw.draft.value?.points).toEqual([[100, 100]]);
    expect(drawn.value?.roads).toHaveLength(1);
    draw.undo();
    draw.undo();
    expect(drawn.value).toBeUndefined();
    expect(draw.canUndo.value).toBe(false);
  });

  it("refuses the point past a line's limit", () => {
    const { draw, tap } = session();
    for (let i = 0; i < 501; i++) tap(100 + i * 10, 0);
    expect(draw.refused.value).toBe("tooManyPoints");
    expect(draw.draft.value?.points).toHaveLength(500);
  });

  it("forgets the history and the choice when the place is loaded afresh", () => {
    const { draw, tap } = withRoad();
    tap(150, 0);
    draw.reset();
    expect(draw.canUndo.value).toBe(false);
    expect(draw.selected.value).toBeNull();
  });
});
