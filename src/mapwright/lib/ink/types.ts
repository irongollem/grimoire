/*
 * The seams of the ink renderer (#1456). `buildScene` turns a town at a moment into a display list in sheet
 * units, purely; `renderScene` plays the list on a canvas. Tests read the list and never need a canvas.
 */
import type { Label, TownBand, TownModel } from "@/mapwright/public/town";
import type { DeclineCore, Harm } from "@/mapwright/lib/ink/decline";
import type { Culture, Decline, DeclineCause, InkPin, MapUnits } from "@/mapwright/public/ink";
import type { Point, Seed, View } from "@/mapwright/public/types";
import type { HandSpec } from "@/mapwright/lib/ink/hands";
import type { FontSet } from "@/mapwright/lib/ink/fonts";
import type { Cliff } from "@/mapwright/lib/strokes";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";

export type Rgb = readonly [number, number, number];

/** Hair, fine, medium, heavy. */
export type Weight = 0 | 1 | 2 | 3;

/** Bottom to top. "ink" is a canvas of its own, because it is erased into. */
export const LAYERS = ["paper", "ground", "wash", "ink", "fade", "letters", "furniture", "overlay"] as const;
export type LayerId = (typeof LAYERS)[number];

/** Many subpaths of one style. `points` holds x,y pairs; `starts` the point index where each subpath begins. */
export interface Shape {
  points: Float32Array;
  starts: Uint32Array;
  closed: boolean;
}

export interface FontSpec {
  family: string;
  weight: number;
  style: "normal" | "italic";
  size: number;
  /** Extra units between glyphs. */
  tracking: number;
  caps: boolean;
}

export type ImageName = "ground" | "fade" | "grain" | "granulation";

export type Op =
  | { t: "fill"; shape: Shape; rgb: Rgb; alpha: number; erase?: true; clip?: Shape }
  | {
      t: "stroke";
      shape: Shape;
      rgb: Rgb;
      alpha: number;
      width: number;
      cap: "round" | "butt";
      join: "round" | "miter";
      dash?: readonly number[];
      erase?: true;
      clip?: Shape;
    }
  | { t: "discs"; xyr: Float32Array; rgb: Rgb; alpha: number; outline?: { rgb: Rgb; alpha: number; width: number } }
  /** One glyph (or a short run) centred on x,y, rotated by the unit vector cos,sin. `halo` is a stroke width. */
  | {
      t: "glyph";
      text: string;
      font: FontSpec;
      x: number;
      y: number;
      cos: number;
      sin: number;
      scale: number;
      rgb: Rgb;
      alpha: number;
      halo?: number;
      erase?: true;
    }
  /** Not tiled: stretched over the sheet. */
  | { t: "image"; image: ImageName; tile: boolean; alpha: number }
  | {
      t: "radial";
      x: number;
      y: number;
      r0: number;
      r1: number;
      stops: readonly (readonly [number, Rgb, number])[];
    };

export interface OpSink {
  push(layer: LayerId, op: Op): void;
}

export interface RasterImage {
  cols: number;
  rows: number;
  rgba: Uint8ClampedArray;
}

export interface Sheet {
  width: number;
  height: number;
  view: View;
  /** Units per metre. */
  k: number;
  /** 0 at city scale, 1 at hamlet scale. */
  closeness: number;
  seed: Seed;
  x(metres: number): number;
  y(metres: number): number;
  len(metres: number): number;
  weight(weight: Weight): number;
  /** Projects to x,y pairs with the hand's vertex wobble (units), keyed by the quantised metre position. */
  ring(points: readonly Point[], wobble: number): Float32Array;
  visible(mx: number, my: number, marginMetres: number): boolean;
}

export interface PenStroke {
  id: string;
  weight: Weight;
  rgb?: Rgb;
  alpha?: number;
  dash?: readonly number[] | "dots";
  /** May run dry, in a hand that does. */
  breaks?: boolean;
  /** Thick at the start, thin at the end. */
  taper?: boolean;
  /** Keys the stroke's noise; from position, never from a counter. */
  key: number;
}

export interface Pen {
  /** A natural line (road edge, bank, hedge): wavering. `pts` are x,y pairs in units. */
  line(pts: ArrayLike<number>, closed: boolean, stroke: PenStroke): void;
  /** Ruled edges with the hand's corners (buildings, walls). `skip[i]` leaves out edge i. */
  edges(pts: ArrayLike<number>, closed: boolean, stroke: PenStroke, skip?: readonly boolean[]): void;
  tick(x0: number, y0: number, x1: number, y1: number, stroke: PenStroke): void;
  /** Emits what is batched. Call at every painter's-order boundary. */
  flush(sink: OpSink, layer: LayerId): void;
}

export type Pigment =
  | "water"
  | "green"
  | "roof"
  | "earth"
  | "straw"
  | "stone"
  | "rubric"
  | "paper"
  | "shadow"
  /** The seasons' own: autumn crowns, spring blossom, winter roofs and ground. */
  | "russet"
  | "blossom"
  | "snow";

export interface WashStroke {
  id: string;
  pigment: Pigment;
  /** 0..1, the alpha before the paint's own changes. */
  strength: number;
  /** Pigment pools where the wash stops. */
  rim?: boolean;
  /** The lines the rim pools along instead of the whole outline, still clipped to the shape. */
  rimAlong?: Shape;
  /** Fills with paper when the paint has no colour, so nothing shows through. */
  knockout?: boolean;
  key: number;
}

export interface Brush {
  wash(shape: Shape, stroke: WashStroke): void;
  /** Emits to the "wash" layer. */
  flush(sink: OpSink): void;
}

export interface TextMeasurer {
  width(text: string, font: FontSpec): number;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What a land's names are: a place, a realm, a sea, a river, a feature of the land (a range, a wood, a desert), a pass or a ruin. */
export type LandLabelKind = "place" | "realm" | "sea" | "river" | "lake" | "feature" | "mark";

export interface PlacedLabel {
  id: string;
  kind: Label["kind"] | LandLabelKind | "pin";
  text: string;
  font: FontSpec;
  rgb: Rgb;
  alpha: number;
  glyphs: { ch: string; x: number; y: number; cos: number; sin: number; scale: number }[];
  boxes: Box[];
  /** One of the few most important names: it keeps a patch of paper on a painting (`paintedNames.ts`). */
  patched?: true;
  /** A village's, hamlet's, watch tower's or street's name: a painting may leave it off. */
  small?: true;
}

export interface TitleBlock {
  /** Said under the name in place of what the map would say of itself: a window names its own place. */
  sentence?: string;
  name: string;
  /** "land" titles a land: its plate reads "Land" in place of a band of souls, and its scale bar counts miles or kilometres. */
  band: TownBand | "land";
  /** The souls the plate counts: for a waning town, those left, not those the model housed. */
  souls: number;
  /** The decline: a ruined or abandoned place's plate says what stands ("Ruins of a town"), not a count of souls. */
  decline?: Decline;
  /** Why it fell: the plate says "in the grip of frost" where it would say only "waning". Ignored without a decline. */
  cause?: DeclineCause;
  dateLine?: string;
}

export type Quality = "draft" | "final";

export interface DrawInput {
  /** `townAt(model, t)`. Never written to. */
  town: TownModel;
  t: number;
  sheet: Sheet;
  /** The sheet's hand with the mood's paper and ink; the same object as `mood.hand`. */
  hand: HandSpec;
  /** What the mood changes in the drawing: colours, lights, the season's and the water's looks. */
  mood: MoodSpec;
  /** The builders' culture: how buildings, furniture and lettering are drawn. */
  culture: Culture;
  /** How far the place has fallen: which buildings are shells, which walls broken, what has grown over. */
  decline: Decline;
  /** Why it fell (already `causeOf`: never set while the decline is none). Absent is the plain, even decline. */
  cause?: DeclineCause;
  /** The town's heart, set together with `cause`; `fallsAt` reads it. */
  core?: DeclineCore;
  /** Where the town burned and flooded; absent unless the cause is fire or flood or a scar was painted. */
  harm?: Harm;
  pen: Pen;
  brush: Brush;
  furniture: Furniture;
  /** The brushed cliffs' crests, high ground on the left, in metres. */
  cliffs?: readonly Cliff[];
  /** "draft", while a slider is moving, leaves out the finest strokes. Absent is "final". */
  quality?: Quality;
}

/** Everything the maintainer's hand-drawn glyph art will replace sits behind this one interface. */
export interface Furniture {
  /** `boxes` are what lettering must keep clear of; `plan` goes back into `draw`. */
  layout(sheet: Sheet, title: TitleBlock, units: MapUnits, fonts: FontSet, measure: TextMeasurer): { boxes: Box[]; plan: unknown };
  /** `green` is the colour of a hedge's wash where the paint has colour, null where it is ink only. */
  draw(sink: OpSink, plan: unknown, hand: HandSpec, pen: Pen, rubric?: Rgb, green?: Rgb | null): void;
  tree(pen: Pen, brush: Brush, x: number, y: number, r: number, style: "disc" | "cloud" | "standing", key: number, mood: MoodSpec): void;
  /**
   * The pins' markers and name plates on the "overlay" layer, above the lettering and the furniture. A plate is
   * moved clear of `avoid`, the other pins and the sheet's edge; returns every box drawn.
   */
  pins(
    sink: OpSink,
    pins: readonly { pin: InkPin; x: number; y: number }[],
    avoid: readonly Box[],
    bounds: { width: number; height: number },
    fonts: FontSet,
    measure: TextMeasurer,
    /** The mood's reds; absent is the day's. */
    tones?: { rubric: Rgb; hot: Rgb },
  ): Box[];
}

export interface InkScene {
  width: number;
  height: number;
  layers: Record<LayerId, Op[]>;
  images: { ground?: RasterImage; fade: RasterImage; grain: RasterImage; granulation?: RasterImage };
  placed: PlacedLabel[];
  /** The colour of the sheet's paper in this mood: the lettering plate lights its names with it. */
  paper: Rgb;
  dropped: string[];
  /** The names that found room, as lettered: what the picture says (#1460). */
  printed: string[];
  counts: { buildings: number; standing: number; ops: number };
}
