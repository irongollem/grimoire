/*
 * The footprints of the landmarks (#1456), as data: metres in the landmark's own frame, x along its angle and
 * y a quarter turn further on. For docks and mills +y is the water side. Rings are implicitly closed (the
 * first point is not repeated). Nothing here is random: a landmark of one kind has one shape.
 */
import { direction } from "@/mapwright/lib/trig";
import type { BuildingPart, LandmarkKind, LandmarkStage } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

export const LANDMARK_RADIUS: Record<LandmarkKind, number> = {
  temple: 30,
  keep: 50,
  mill: 13,
  well: 10,
  hall: 16,
  guildhall: 16,
  docks: 22,
};

interface PartPlan {
  role: string;
  ring: Point[];
  ridge: [Point, Point];
}

interface StagePlan {
  parts: PartPlan[];
  enclosure?: { kind: "palisade" | "curtain"; ring: Point[]; towers: Point[] };
  mound?: number;
}

/** A rectangle of half sides hw and hd, turned about its middle; the ridge runs along the longer side. */
function rect(role: string, cx: number, cy: number, hw: number, hd: number, turn = 0): PartPlan {
  const [c, s] = direction(turn);
  const put = (x: number, y: number): Point => [cx + c * x - s * y, cy + s * x + c * y];
  return {
    role,
    ring: [put(-hw, -hd), put(hw, -hd), put(hw, hd), put(-hw, hd)],
    ridge: hw >= hd ? [put(-hw, 0), put(hw, 0)] : [put(0, -hd), put(0, hd)],
  };
}

function octagon(role: string, cx: number, cy: number, r: number): PartPlan {
  const d = r * 0.7071;
  return {
    role,
    ring: [
      [cx + r, cy],
      [cx + d, cy + d],
      [cx, cy + r],
      [cx - d, cy + d],
      [cx - r, cy],
      [cx - d, cy - d],
      [cx, cy - r],
      [cx + d, cy - d],
    ],
    ridge: [
      [cx - r, cy],
      [cx + r, cy],
    ],
  };
}

/** Seven uneven corners, 36 to 43 m out: the palisade of the motte and later the curtain and its towers. */
const KEEP_WARD: Point[] = [
  [42, 0],
  [23.1, 28.9],
  [-8.9, 39],
  [-38.7, 18.7],
  [-32.4, -15.6],
  [-9.1, -40],
  [23.7, -29.7],
];

const PLANS: Record<LandmarkKind, Record<string, StagePlan>> = {
  temple: {
    // The shrine is the temple's east end and tower at about 0.62 of the size, without the transept.
    shrine: {
      parts: [
        rect("nave", 0, 0, 10.5, 3.7),
        {
          role: "chancel",
          ring: [
            [10.5, -3.7],
            [13.1, -2.6],
            [14.2, 0],
            [13.1, 2.6],
            [10.5, 3.7],
          ],
          ridge: [
            [10.5, -3.7],
            [10.5, 3.7],
          ],
        },
        rect("tower", -11.8, 0, 2.8, 2.8),
      ],
    },
    temple: {
      parts: [
        rect("nave", 0, 0, 17, 6),
        {
          role: "chancel",
          ring: [
            [17, -6],
            [21.2, -4.2],
            [23, 0],
            [21.2, 4.2],
            [17, 6],
          ],
          ridge: [
            [17, -6],
            [17, 6],
          ],
        },
        rect("transept", 5, 0, 4.5, 12),
        rect("tower", -19, 0, 4.5, 4.5),
      ],
    },
  },
  keep: {
    motte: {
      mound: 46,
      enclosure: { kind: "palisade", ring: KEEP_WARD, towers: [] },
      parts: [rect("donjon", 0, 0, 10, 10, 0.4)],
    },
    keep: {
      enclosure: { kind: "curtain", ring: KEEP_WARD, towers: KEEP_WARD },
      parts: [rect("donjon", 0, 0, 10, 10, 0.4), rect("range", -8.3, 18.2, 9, 5, 2)],
    },
  },
  // Open sided: one long roof.
  hall: { hall: { parts: [rect("hall", 0, 0, 13, 6)] } },
  // A U round a yard that opens toward +y.
  guildhall: {
    guildhall: {
      parts: [rect("hall", 0, -6, 12, 4.5), rect("wing", -8.5, 3.5, 3.5, 5), rect("wing", 8.5, 3.5, 3.5, 5)],
    },
  },
  mill: { mill: { parts: [rect("mill", 0, 0, 7, 5), octagon("wheel", 0, 8, 3)] } },
  docks: {
    docks: {
      parts: [
        rect("quay", 0, 0, 18, 3),
        rect("jetty", -12, 15.5, 1.5, 12.5),
        rect("jetty", 0, 15.5, 1.5, 12.5),
        rect("jetty", 12, 15.5, 1.5, 12.5),
      ],
    },
  },
  well: { well: { parts: [octagon("well", 0, 0, 2.6)] } },
};

/** `raw` is raw time; the generator turns it into born once the dwellings are ranked. */
export function landmarkStage(kind: LandmarkKind, form: string, at: Point, angle: number, raw: number): LandmarkStage {
  // hasOwn, so a form such as "toString" cannot find something on the prototype.
  if (!Object.hasOwn(PLANS[kind], form)) throw new Error(`No ${form} form of ${kind}`);
  const plan = PLANS[kind][form];
  const [c, s] = direction(angle);
  const put = ([x, y]: Point): Point => [at[0] + c * x - s * y, at[1] + s * x + c * y];
  const parts: BuildingPart[] = plan.parts.map((part) => ({
    born: raw,
    role: part.role,
    ring: part.ring.map(put),
    ridge: [put(part.ridge[0]), put(part.ridge[1])],
  }));
  const stage: LandmarkStage = { born: raw, form, parts };
  if (plan.enclosure) {
    const { kind: wall, ring, towers } = plan.enclosure;
    stage.enclosure = { kind: wall, ring: ring.map(put), towers: towers.map(put) };
  }
  if (plan.mound !== undefined) stage.mound = plan.mound;
  return stage;
}
