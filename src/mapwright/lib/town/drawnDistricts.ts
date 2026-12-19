/*
 * The districts the DM drew (#1456): a closed ring that bounds a ward and names it. The generator's wards are laid
 * first and a drawn district is laid over them, so nothing outside its ring is touched.
 *
 * - A lot whose centre lies inside the ring belongs to it. Two rings that overlap: the one earlier in the list keeps
 *   the lot. A lot inside none keeps the ward it had; a generated ward that loses every lot is folded into the
 *   district that took most of them, with its blocks.
 * - The ward's id is `dist-<id>` and its label's `district:drawn:<id>`, so a name the DM typed over it stays when the
 *   ring is redrawn. A district with no houses is no ward and has no name; the name is dated from the first house.
 * - The DM's name beats a generated one (generated wards give the name up, in names.ts), but a name is printed once:
 *   of two districts with one name the earlier keeps it. The DM's own edit of a label (recipe.names) beats all.
 */
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import type { Block, Lot, Ward } from "@/mapwright/public/town";
import type { DrawnDistrict, Point } from "@/mapwright/public/types";

export const DISTRICT_WARD = "dist-";
export const districtWardId = (id: string) => `${DISTRICT_WARD}${id}`;
export const districtLabelId = (id: string) => `district:drawn:${id}`;

interface Laid {
  wards: Ward[];
  lots: Lot[];
  blocks: Block[];
}

export function holdDistricts(laid: Laid, districts: readonly DrawnDistrict[]): Laid {
  if (districts.length === 0) return laid;
  const takenBy = (ring: readonly Point[]): number => {
    const [x, y] = ringCentroid(ring);
    return districts.findIndex((d) => pointInRing(d.ring, x, y));
  };
  const former = new Map<string, string>(laid.lots.map((lot) => [lot.id, lot.ward ?? ""]));
  const joined = new Map<string, number[]>();
  const lots = laid.lots.map((lot): Lot => {
    const at = takenBy(lot.ring);
    if (at < 0) return lot;
    const held = joined.get(districts[at].id);
    if (held) held.push(lot.born);
    else joined.set(districts[at].id, [lot.born]);
    return { ...lot, ward: districtWardId(districts[at].id) };
  });
  const homes = districts.filter((d) => joined.has(d.id));
  if (homes.length === 0) return laid;
  // Which district took most of each generated ward's lots: where the ward goes if it is left with none.
  const lost = new Map<string, Map<string, number>>();
  lots.forEach((lot) => {
    const was = former.get(lot.id) ?? "";
    if (lot.ward === null || lot.ward === was || !lot.ward.startsWith(DISTRICT_WARD)) return;
    const row = lost.get(was) ?? new Map<string, number>();
    row.set(lot.ward, (row.get(lot.ward) ?? 0) + 1);
    lost.set(was, row);
  });
  const left = new Set(lots.map((lot) => lot.ward));
  const absorbed = new Map<string, string>();
  for (const [was, row] of lost) {
    if (left.has(was)) continue;
    const best = [...row].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    absorbed.set(was, best[0]);
  }
  const blocks = laid.blocks.map((block): Block => {
    const at = takenBy(block.ring);
    if (at >= 0 && joined.has(districts[at].id)) return { ...block, ward: districtWardId(districts[at].id) };
    const into = block.ward === null ? undefined : absorbed.get(block.ward);
    return into === undefined ? block : { ...block, ward: into };
  });
  const wards = [
    ...laid.wards.filter((ward) => !absorbed.has(ward.id)),
    ...homes.map((d): Ward => {
      const [x, y] = ringCentroid(d.ring);
      return { id: districtWardId(d.id), kind: "residential", seed: [x + 0, y + 0], born: Math.min(...(joined.get(d.id) ?? [])) };
    }),
  ];
  return { wards, lots, blocks };
}

export interface DistrictLabel {
  id: string;
  born: number;
  text: string;
  ref: string;
  at: Point;
  span: [Point, Point] | null;
}

/** The names a drawn district prints, each once: a later district that says what an earlier one does goes unnamed. */
export function drawnDistrictLabels(
  districts: readonly DrawnDistrict[],
  wards: readonly Ward[],
  lots: readonly Lot[],
  place: (centroids: readonly Point[]) => { at: Point; span: [Point, Point] | null } | null,
): { labels: DistrictLabel[]; used: Set<string> } {
  const used = new Set<string>();
  const labels: DistrictLabel[] = [];
  for (const d of districts) {
    const ward = wards.find((w) => w.id === districtWardId(d.id));
    const key = d.name.toLowerCase();
    if (!ward || used.has(key)) continue;
    used.add(key);
    const found = place(lots.filter((lot) => lot.ward === ward.id).map((lot) => ringCentroid(lot.ring)));
    labels.push({ id: districtLabelId(d.id), born: ward.born, text: d.name, ref: ward.id, at: found?.at ?? ward.seed, span: found?.span ?? null });
  }
  return { labels, used };
}
