import { describe, expect, it } from "vitest";
import { shallowRef } from "vue";
import { useMapDraw } from "@/mapwright/composables/useMapDraw";
import type { WaterAreas } from "@/mapwright/lib/draw/drawnEdit";
import type { Drawn, Point } from "@/mapwright/public/types";

const river: WaterAreas = [[[[-20, -500], [20, -500], [20, 500], [-20, 500], [-20, -500]]]];

function session() {
  const water = shallowRef<WaterAreas | undefined>(river);
  const drawn = shallowRef<Drawn | undefined>();
  let ids = 0;
  const draw = useMapDraw({
    drawn: () => drawn.value,
    water: () => water.value,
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
  return { draw, drawn, water, tap, drag };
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
    // Not chosen: the next tap or drag is the next road, not a change to this one.
    expect(draw.selected.value).toBeNull();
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
    expect(draw.name.value).toBe("");
  });

  it("renames the chosen district, but never to nothing", () => {
    const { draw, drawn, tap, drag } = session();
    draw.kind.value = "district";
    draw.rename("Docks");
    drag([100, 0], [200, 0], [200, 100]);
    draw.mode.value = "select";
    tap(150, 0);
    draw.rename("   ");
    expect(draw.refused.value).toBe("noName");
    expect(drawn.value?.districts[0].name).toBe("Docks");
    draw.rename(" Fishmarket ");
    expect(drawn.value?.districts[0].name).toBe("Fishmarket");
    // The same name again is no step to undo.
    draw.rename("Fishmarket");
    draw.undo();
    expect(drawn.value?.districts[0].name).toBe("Docks");
    // The box for the next one is empty again.
    draw.mode.value = "new";
    expect(draw.name.value).toBe("");
  });

  /** A road from (100, 0) to (200, 0), let go of. */
  function withRoad() {
    const made = session();
    made.drag([100, 0], [200, 0]);
    return made;
  }

  /** The same, with the road picked in Select. */
  function withChosenRoad() {
    const made = withRoad();
    made.draw.mode.value = "select";
    made.tap(150, 0);
    return made;
  }

  it("selects on a tap, lets go on bare ground without starting a line, and deletes", () => {
    const { draw, drawn, tap } = withRoad();
    draw.mode.value = "select";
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
    const { draw, drawn } = withChosenRoad();
    draw.begin([200, 0], { tapSlopMetres: 5 });
    draw.to([250, 80]);
    expect(draw.shown.value[0]).toMatchObject({ points: [[100, 0], [250, 80]] });
    expect(drawn.value?.roads[0].points[1]).toEqual([200, 0]);
    draw.end();
    expect(drawn.value?.roads[0].points).toEqual([[100, 0], [250, 80]]);
  });

  it("does not nudge a point that was only tapped", () => {
    const { draw, drawn, tap } = withChosenRoad();
    tap(203, 2);
    expect(drawn.value?.roads[0].points[1]).toEqual([200, 0]);
    expect(draw.selected.value?.type).toBe("road");
  });

  it("starts a new road from a road's end or its side, joined to it, by drag or by tap", () => {
    const { draw, drawn, tap, drag } = withRoad();
    drag([201, 2], [250, 80]);
    expect(drawn.value?.roads[0].points).toEqual([[100, 0], [200, 0]]);
    expect(drawn.value?.roads[1].points[0]).toEqual([200, 0]);
    tap(150, 3);
    tap(150, -80);
    draw.finish();
    expect(drawn.value?.roads[2].points[0]).toEqual([150, 0]);
    drag([120, -60], [120, -3]);
    expect(drawn.value?.roads[3].points.at(-1)).toEqual([120, 0]);
    // By the end of a road the end wins, though the line beside it is nearer.
    drag([196, 1], [196, 90]);
    expect(drawn.value?.roads[4].points[0]).toEqual([200, 0]);
  });

  it("bridges from the end of a road, and leaves a wall's points where they were put", () => {
    const { draw, drawn, tap, drag } = session();
    drag([-100, 0], [-30, 0]);
    draw.kind.value = "bridge";
    tap(-28, 2);
    tap(30, 0);
    expect(drawn.value?.bridges[0].from).toEqual([-30, 0]);
    draw.kind.value = "wall";
    tap(-28, 2);
    expect(draw.draft.value?.points).toEqual([[-28, 2]]);
  });

  it("changes nothing by a drag in Select that did not start on the chosen thing's point", () => {
    const { draw, drawn, drag } = withChosenRoad();
    drag([200, 80], [300, 80]);
    expect(drawn.value?.roads).toHaveLength(1);
    expect(draw.draft.value).toBeNull();
  });

  it("will not move a bridge's end into the water", () => {
    const { draw, drawn, tap } = session();
    draw.kind.value = "bridge";
    tap(-30, 0);
    tap(30, 0);
    draw.mode.value = "select";
    tap(0, 0);
    draw.begin([30, 0], { tapSlopMetres: 5 });
    draw.to([0, 0]);
    draw.end();
    expect(draw.refused.value).toBe("bridgeBank");
    expect(drawn.value?.bridges[0].to).toEqual([30, 0]);
  });

  it("changes the chosen road's class and leaves the others", () => {
    const { draw, drawn, tap, drag } = withRoad();
    drag([100, 100], [200, 100]);
    draw.mode.value = "select";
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
    const { draw } = withChosenRoad();
    draw.reset();
    expect(draw.canUndo.value).toBe(false);
    expect(draw.selected.value).toBeNull();
    expect(draw.mode.value).toBe("new");
  });

  it("marks a bridge the water has left, keeps it, and lets it be moved back point by point", () => {
    const { draw, drawn, water, tap } = session();
    draw.kind.value = "bridge";
    tap(-30, 0);
    tap(30, 0);
    expect(draw.stranded.value.size).toBe(0);
    water.value = undefined;
    expect(draw.stranded.value.size).toBe(0);
    water.value = [[[[180, -500], [220, -500], [220, 500], [180, 500], [180, -500]]]];
    expect([...draw.stranded.value]).toEqual(["f1"]);
    expect(drawn.value?.bridges).toHaveLength(1);

    // Under a New shape the tap goes to it all the same.
    tap(0, 0);
    expect(draw.mode.value).toBe("select");
    expect(draw.selected.value?.id).toBe("f1");
    draw.begin([-30, 0], { tapSlopMetres: 5 });
    draw.to([160, 0]);
    draw.end();
    expect(drawn.value?.bridges[0].from).toEqual([160, 0]);
    expect(draw.stranded.value.size).toBe(1);
    draw.begin([30, 0], { tapSlopMetres: 5 });
    draw.to([240, 0]);
    draw.end();
    expect(draw.stranded.value.size).toBe(0);
  });

  it("drops the line in hand when another kind is taken up", () => {
    const { draw, tap } = session();
    tap(100, 0);
    draw.kind.value = "wall";
    expect(draw.draft.value).toBeNull();
  });

  it("does not bring a deleted thing back when the drag that was moving it ends", () => {
    const { draw, drawn } = withChosenRoad();
    draw.begin([200, 0], { tapSlopMetres: 5 });
    draw.to([250, 80]);
    draw.remove();
    draw.end();
    expect(drawn.value).toBeUndefined();
  });

  it("keeps the first finger's gesture when a second comes down", () => {
    const { draw, drawn } = session();
    draw.begin([100, 0], { tapSlopMetres: 5 });
    draw.to([200, 0]);
    draw.begin([100, 300], { tapSlopMetres: 5 });
    draw.end();
    expect(drawn.value?.roads[0].points).toEqual([[100, 0], [200, 0]]);
  });

  it("stops a tapped line carried on by a drag at the point limit, and says so", () => {
    const { draw, tap, drag } = session();
    for (let i = 0; i < 499; i++) tap(100 + i * 10, 0);
    drag([6000, 0], [6000, 100], [6100, 100]);
    expect(draw.draft.value?.points).toHaveLength(500);
    expect(draw.refused.value).toBe("tooManyPoints");
    draw.finish();
    expect(draw.draft.value).toBeNull();
  });
});
