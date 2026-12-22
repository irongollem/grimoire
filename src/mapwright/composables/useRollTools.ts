/**
 * The tool in hand and the year looked at (#1456), which either maker's screen has: the brush and the places pins
 * are both makers' tools, and every tool works on today's map.
 */
import { ref, watch, type Ref } from "vue";
import type { MapTool } from "@/mapwright/lib/place/mapTool";

interface RollTool {
  on: Ref<boolean>;
  reset: () => void;
}

export function useRollTools({
  brush,
  pins,
  locks,
  look,
}: {
  brush: RollTool;
  pins: RollTool;
  /** The town keeps its Lock among its own tools and leaves this out. */
  locks?: RollTool;
  /** Draws the map as of `year`; null is today. */
  look: (year: number | null, quality: "draft" | "final") => void;
}) {
  const tool = ref<MapTool | null>(null);
  /** The year looked at, never stored; null is today. */
  const year = ref<number | null>(null);

  function lookAt(next: number | null, quality: "draft" | "final" = "final") {
    year.value = next;
    if (next !== null) tool.value = null;
    look(next, quality);
  }

  watch(tool, (now) => {
    brush.on.value = now === "paint";
    pins.on.value = now === "places";
    if (locks) locks.on.value = now === "lock";
    if (now && year.value !== null) lookAt(null);
  });

  /** Histories and selections belong to the place as loaded. */
  function forget() {
    brush.reset();
    pins.reset();
    locks?.reset();
    year.value = null;
  }

  return { tool, year, lookAt, forget };
}
