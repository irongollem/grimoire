/*
 * The named landmarks of a town at a moment (#1460, "Place all" matching by name): what a place of the same name
 * would stand on. A landmark is tied to its lettering by `Label.ref` (the landmark's id), so no guess from position is
 * needed. Houses carry no label and no name, and streets and districts are not buildings, so they are never here.
 */
import type { TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

export interface NamedLandmark {
  name: string;
  /** Metres from the sheet's centre, where the landmark stands. */
  at: Point;
}

/**
 * The landmarks standing at `t` that have a name on the map. One a pin already holds is left out: its place is
 * already on the map. The name is the lettering as it reads at `t` (the DM's own edit of it included).
 */
export function namedLandmarks(model: Pick<TownModel, "labels" | "landmarks">, t: number): NamedLandmark[] {
  const landmarks = new Map(model.landmarks.map((l) => [l.id, l]));
  return model.labels.flatMap((label) => {
    const landmark = label.kind === "landmark" ? landmarks.get(label.ref) : undefined;
    if (!landmark || landmark.pin !== null || !landmark.stages.some((s) => s.born <= t)) return [];
    const text = label.texts.filter((entry) => entry.born <= t).at(-1)?.text.trim();
    return text ? [{ name: text, at: landmark.at }] : [];
  });
}
