/*
 * A landmark that is a place is not lettered (#1456, decision 8). The kept picture is what players see, and a
 * place they have not been shown must not be named on it: its pin carries the name instead.
 */
import type { TownModel, TownRecipe } from "@/mapwright/public/town";

/** The answer for each model, so the renderer's own per-model caches still hit. */
const made = new WeakMap<TownModel, { key: string; model: TownModel }>();

/** The model without the names of landmarks pinned as places. The model itself is never changed. */
export function unnamedPlaces(model: TownModel, pins: TownRecipe["pins"]): TownModel {
  const places = new Set(pins.filter((pin) => pin.locationId).map((pin) => pin.id));
  const hidden = new Set(
    model.landmarks.filter((mark) => mark.pin !== null && places.has(mark.pin)).map((mark) => mark.id),
  );
  if (hidden.size === 0) return model;
  const key = JSON.stringify([...hidden]);
  const held = made.get(model);
  if (held?.key === key) return held.model;
  const shown = { ...model, labels: model.labels.filter((label) => label.kind !== "landmark" || !hidden.has(label.ref)) };
  made.set(model, { key, model: shown });
  return shown;
}
