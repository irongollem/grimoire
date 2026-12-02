import { pathSampler } from "./pathMotion.ts";

/**
 * A picture-book scene: one painting cut into layers, moved a little by code.
 *
 * The painter paints the empty room (the plate) and each moving part on a
 * transparent background (~/Desktop/art-955/scenes). A scene file places the
 * parts, says how each one moves, and adds what code does better than paint:
 * contact shadows, light spill, steam, motes in the light and one colour grade.
 * `render.ts` draws it on a canvas, in the app's Book Nook and in the promo
 * pipeline's film.ts (which adds a Reel's lines and sound: see ReelScene in
 * scripts/promo/scenes/reel.ts). See docs/promo-videos.md, "Picture-book scenes".
 *
 * Everything here is pure and has no DOM, so the maths is tested and the same
 * file drives a scene in the app. Every motion repeats exactly
 * once its scene's `loop` has passed, so a scene plays forever without a seam:
 * a motion's period is rounded to a whole number of cycles per loop.
 */

export type Point = {
  x: number;
  y: number;
};

export type Rect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

/** How far the world shifts when the viewer looks to the edge (tilt of 1), as a fraction of the window. */
export const TILT_REACH = { x: 0.035, y: 0.02 };

/**
 * What a screen looks through: a window onto the room, cover-fitted to the whole canvas. `tilt` (each -1..1)
 * is the viewer looking round the room; `breathe` (0..1) scales the camera's own drift and push.
 */
export type View = {
  window: Rect;
  tilt?: Point;
  breathe?: number;
};

export type Scene = {
  id: string;
  /** What the series calls it, and the intro card's title. */
  title: string;
  /**
   * The room's extent in pixels: every coordinate in the scene is in room space. Without a view the canvas is
   * the room (a Reel's frame).
   */
  size: { width: number; height: number };
  /** The parts of the room each kind of screen shows: "wide" is a TV, the Table or the Atlas, "tall" a phone. */
  windows?: Partial<Record<"wide" | "tall", Rect>>;
  /**
   * An ornamental frame with a transparent opening, drawn over everything in screen space; it never moves. A frame
   * covers a screen's edge, so it comes in two shapes, tall for a phone and wide for a TV or the website; a screen
   * whose shape is missing shows no frame rather than a stretched one. `style` names the stock frame it came from
   * (`own-…` for one the DM uploaded) and `name` what the picker calls an own frame. `fit` is how it meets a screen of another shape: `slice` (default) keeps
   * its ornaments and stretches the plain bands, `cover` scales evenly and crops.
   */
  frame?: {
    style?: string;
    name?: string;
    fit?: "slice" | "cover";
    tall?: string;
    wide?: string;
    /**
     * How far the frame shifts against the camera's `path`, as a fraction of it (0.03 moves it 30 pixels for every
     * 1000 the view travels). A viewer craning to see a room through an opening moves their head the other way, so
     * the opening slides a little against the room rather than the room scrolling behind a still cut-out. Absent,
     * the frame never moves.
     */
    follow?: number;
  };
  /** Seconds after which every motion repeats exactly. */
  loop: number;
  /** Slow drift of the viewpoint, which is what makes the depths part (parallax). */
  camera: {
    /** Largest sideways drift, as a fraction of the frame's width (0.012 is 1.2 per cent). */
    drift: number;
    /** Largest push-in, as a fraction of scale (0.015 is 1.5 per cent closer at the peak). */
    push: number;
    /**
     * Where the view travels, for a scene wider or taller than the frame: the point the frame is centred on, in
     * pixels from the frame's centre at depth 1 (x right, y down), at `at` seconds into the loop. The camera
     * eases from one to the next and from the last back to the first by the loop's end, so it loops; two equal
     * points in a row hold the view. The drift and push still play on top.
     */
    path?: { at: number; x: number; y: number }[];
    /**
     * The depth that holds still as the view moves, 0 when absent (then a part moves by its depth times the drift,
     * all one way). With a focus, everything at that depth stays put, nearer things move one way and farther things
     * the other, as when the eye circles what it looks at: a juggler stays on the floor he stands on while the stands
     * behind him and the bench in front slide apart (the maintainer, 15 Nov 2026).
     */
    focus?: number;
  };
  /** Everything drawn, back to front: the plate, the parts, and the effects between them. */
  stack: Item[];
  grade: Grade;
  /** Seed for every pseudo-random choice (flicker, steam, motes), so a take renders the same twice. */
  seed: number;
};

export type Item = Layer | Effect;

export type Layer = {
  kind: "layer";
  id: string;
  /** What the studio calls it, when the maker renamed it; the promo scenes leave it out. */
  name?: string;
  /** An image file in the scene's art folder. */
  src: string;
  /**
   * How far the layer moves with the camera: the plate is 1, a layer behind it less, a layer in front of
   * it more. A part standing on something in the plate shares the plate's depth, or it slides off it.
   */
  depth: number;
  /** The image point (0..1 of its width and height) that is pinned to `at`, and that sways and scales about. */
  anchor: Point;
  /** Where the anchor sits in the frame, in pixels. */
  at: Point;
  /** Drawn width in frame pixels; the height follows the image. */
  width: number;
  opacity?: number;
  /** Additive layers (a flame) brighten what is under them rather than covering it. */
  blend?: "normal" | "screen";
  motions?: Motion[];
  /**
   * Lays the part on a wall that recedes to the right, as the plate's side walls do: the part's right edge is
   * `far` times as tall as its left, shrinking toward the eye level (`horizon`, a frame y), so its top and
   * bottom edges slope the way the wall's own lines do, and `across` (default 1) narrows it, since the wall
   * is seen at an angle. Measure them on the plate. A part painted face-on and hung flat on a side wall reads
   * as pasted on.
   */
  plane?: { horizon: number; far: number; across?: number };
  /**
   * A shadow that belongs to a light: the part's silhouette, thrown on the surface behind it at `cast.depth`
   * (usually a little below the part's own), pinned at the anchor and leaning away from the light named.
   */
  cast?: { light: string; depth: number; opacity: number; blur?: number };
  /** A soft dark ellipse under the anchor, so a part stands on the surface rather than floating over it. */
  shadow?: { rx: number; ry: number; opacity: number; dx?: number; dy?: number };
  /** Something that happens to this part once, on a tap or at a set second of the loop (./moment.ts). */
  moment?: Moment;
};

/** How a second picture, or a hidden part, comes in: a crossfade, or an edge drawing itself across from one side. */
export type Reveal = { kind: "fade" } | { kind: "wipe"; from: "left" | "right" | "top" | "bottom" };

/**
 * A moment: a part changes once, holds, and goes back, so the nook still loops. The change is one of three kinds.
 * `become` swaps the part to a second picture of itself (`src`, placed, sized and lit exactly as the first, so
 * the swap stays in place); `appear` keeps the part hidden until the moment; `travel` sends it along a path once
 * (`points` are offsets from `at`, at least two; the part goes outward only and stays at the end while it holds).
 */
export interface Moment {
  change:
    | { kind: "become"; src: string; reveal: Reveal }
    | { kind: "appear"; reveal: Reveal }
    | {
        kind: "travel";
        points: Point[];
        turn?: boolean;
        /** How large it is on arrival, as times its size at rest (absent, 1): a part that comes nearer grows as it comes. */
        grow?: number;
      };
  /** Seconds of shudder before the change; absent or 0 means none. */
  leadIn?: number;
  /** Seconds the change takes; going back takes as long. */
  duration: number;
  /** Seconds the part stays changed before going back. */
  hold: number;
  /** Plays when a viewer taps the part. */
  onTap?: boolean;
  /** Plays at this second of every loop. */
  at?: number;
}

/** Periods are seconds, rounded to a whole number of cycles per loop. */
export type Motion =
  /** Rocks about the anchor, up to `angle` degrees either way. */
  | { kind: "sway"; angle: number; period: number; phase?: number }
  /** Rises and falls by up to `dy` pixels. */
  | { kind: "bob"; dy: number; period: number; phase?: number }
  /** Wanders by up to `dx`, `dy` pixels on a slow closed path. */
  | { kind: "drift"; dx: number; dy: number; period: number; phase?: number }
  /**
   * Travels a smooth curve through `points` (offsets in pixels from the layer's `at`, at least two) at a steady
   * pace, once round per `period`. Closed (the default) comes back to the first point; open goes to the last
   * and back. `phase` is where along it the part starts, so several parts share one path evenly spread.
   * `turn` rotates the part to face the way it is going. `group` is the studio's: paths sharing a group id are
   * kept identical by its editing helpers (`motions.ts`); the engine ignores it.
   */
  | { kind: "path"; points: Point[]; period: number; phase?: number; closed?: boolean; turn?: boolean; group?: string }
  /**
   * Turns about the anchor, whole turns only: one turn per `period` (rounded to whole turns per loop, so the
   * loop is seamless). `reverse` turns anticlockwise. `phase` (0 by default) is how far round it starts, 0..1.
   * It adds to the part's rotation, so it stacks with a path (position from the path, spin from this).
   */
  | { kind: "spin"; period: number; phase?: number; reverse?: boolean }
  /** A flame's life: stretches and narrows, leans and dims, by up to `amount` (0.1 is ten per cent), `speed` flickers a second. */
  | { kind: "flicker"; amount: number; speed: number }
  /** Hanging cloth: the free end moves up to `amount` pixels sideways, the fixed end (the anchor's row) not at all. */
  | { kind: "billow"; amount: number; period: number; waves?: number };

export type Effect =
  /** Wisps rising from a point (a kettle's spout), drawn as soft blots that grow and fade. */
  | {
      kind: "steam";
      /** What the studio calls it, when the maker renamed it. */
      name?: string;
      at: Point;
      depth: number;
      /** Wisps alive across one loop. */
      count: number;
      /** Seconds each wisp lives; under the loop. */
      life: number;
      /** Pixels risen over a life. */
      rise: number;
      /** Pixels of sideways wander over a life. */
      spread: number;
      /** Radius of a wisp at birth and at death. */
      size: [number, number];
      opacity: number;
      /** Drawn colour, an rgb triple. */
      color: [number, number, number];
    }
  /** Dust drifting in a shaft of light, inside a rectangle. */
  | {
      kind: "motes";
      /** What the studio calls it, when the maker renamed it. */
      name?: string;
      area: Rect;
      depth: number;
      count: number;
      size: [number, number];
      opacity: number;
      color: [number, number, number];
    }
  /** Light thrown on the room around a source, following a flame's flicker when `follows` names its layer. */
  | {
      kind: "light";
      /** What the studio calls it, when the maker renamed it. */
      name?: string;
      at: Point;
      depth: number;
      radius: number;
      color: [number, number, number];
      intensity: number;
      follows?: string;
      /** What a layer's `cast` names. */
      id?: string;
    }
  /** Weather and small living things in a rectangle: embers rise, rain and snow fall, leaves tumble, fireflies wander. */
  | {
      kind: "particles";
      /** What the studio calls it, when the maker renamed it. */
      name?: string;
      style: "embers" | "rain" | "snow" | "fireflies" | "leaves";
      area: Rect;
      depth: number;
      count: number;
      size: [number, number];
      opacity: number;
      color: [number, number, number];
    }
  /** The water painted in a rectangle, moved (./water.ts). The rectangle's top edge is the far waterline. */
  | {
      kind: "water";
      /** What the studio calls it, when the maker renamed it. */
      name?: string;
      area: Rect;
      /** The picture's own: it is the picture's paint that moves. */
      depth: number;
      /** How much it ripples and glints; 1 is the preset. */
      strength: number;
      /** Whether the water also comes towards the viewer or goes away. */
      flow: "still" | "towards" | "away";
    };

/** One colour grade over the whole frame, so the parts and the plate read as one painting. */
export type Grade = {
  /** A colour laid over everything in soft-light, and how strongly. */
  tint: { color: [number, number, number]; amount: number };
  /** Darkening toward the corners, 0..1. */
  vignette: number;
};

/** The painted layers of a scene, back to front. */
export function layersOf(scene: Scene): Layer[] {
  return scene.stack.filter((item): item is Layer => item.kind === "layer");
}

/** Where a layer is drawn at a moment, before the camera. */
export type Pose = {
  dx: number;
  dy: number;
  /** Radians about the anchor. */
  rotate: number;
  scaleX: number;
  scaleY: number;
  /** 0..1, multiplied into the layer's opacity. */
  alpha: number;
  /** A cloth's motion, or none: see `billowOffset`. */
  billow: { amount: number; phase: number; waves: number } | null;
};

export type Camera = {
  dx: number;
  dy: number;
  /** Scale about the frame's centre for a layer at depth 1. */
  scale: number;
  /** The depth that does not move (the scene camera's `focus`); 0 when absent. */
  focus?: number;
};

const TAU = Math.PI * 2;

/** A period rounded to the nearest whole number of cycles in `loop`, at least one, as a frequency (cycles per second). */
export function loopFrequency(loop: number, period: number): number {
  return Math.max(1, Math.round(loop / period)) / loop;
}

/** A small seeded generator, so a scene renders the same on every take. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A wavering signal that repeats exactly every `loop` seconds: a few sine harmonics of the loop, around
 * `speed` cycles a second, each with a seeded phase and a falling weight. Ranges about -1..1.
 */
export function loopNoise(loop: number, speed: number, seed: number): (t: number) => number {
  const rand = seeded(seed);
  const centre = Math.max(1, Math.round(speed * loop));
  const parts = Array.from({ length: 6 }, (_, i) => {
    const k = Math.max(1, Math.round(centre * (0.45 + i * 0.3)));
    return { k, phase: rand() * TAU, weight: 1 / (1 + i * 0.6) };
  });
  const total = parts.reduce((sum, p) => sum + p.weight, 0);
  return (t) => parts.reduce((sum, p) => sum + p.weight * Math.sin((TAU * p.k * t) / loop + p.phase), 0) / total * 1.6;
}

/**
 * The camera at time `t`: a slow figure-of-eight drift and a gentle push in and out, once per loop, on top of
 * the view's travel along its `path`. Looking further right moves the world left, so the path is subtracted.
 * Through a `view` the drift is a fraction of the window's width, `breathe` scales the drift and push, and a
 * tilt shifts the world the other way; parallax then scales that by depth like the rest.
 */
export function cameraAt(scene: Scene, t: number, view?: View): Camera {
  const a = (TAU * t) / scene.loop;
  const path = scene.camera.path ? pathAt(scene.camera.path, scene.loop, t) : { x: 0, y: 0 };
  const width = view ? view.window.w : scene.size.width;
  const breathe = view?.breathe ?? 1;
  const tilt = view?.tilt;
  return {
    dx: breathe * scene.camera.drift * width * Math.sin(a) - path.x - (tilt && view ? tilt.x * TILT_REACH.x * view.window.w : 0),
    dy: breathe * scene.camera.drift * width * 0.5 * Math.sin(2 * a) - path.y - (tilt && view ? tilt.y * TILT_REACH.y * view.window.h : 0),
    scale: 1 + breathe * scene.camera.push * (0.5 - 0.5 * Math.cos(a)),
    ...(scene.camera.focus === undefined ? {} : { focus: scene.camera.focus }),
  };
}

/**
 * Where the frame is drawn at `t`: shifted by `dx`, `dy` (the camera path times `frame.follow`, the same way the
 * view went, so it slides against the room), from a frame fitted `mx`, `my` larger on every side than the screen,
 * the most it ever shifts, so its edge never shows. All zero for a frame that does not follow.
 */
export function frameShift(scene: Scene, t: number): { dx: number; dy: number; mx: number; my: number } {
  const follow = scene.frame?.follow ?? 0;
  const path = scene.camera.path;
  if (!follow || !path || path.length === 0) return { dx: 0, dy: 0, mx: 0, my: 0 };
  const at = pathAt(path, scene.loop, t);
  return {
    dx: at.x * follow,
    dy: at.y * follow,
    mx: Math.ceil(Math.max(...path.map((p) => Math.abs(p.x))) * follow),
    my: Math.ceil(Math.max(...path.map((p) => Math.abs(p.y))) * follow),
  };
}

/**
 * How a room is laid on a canvas: the window (the whole room without a view) cover-fitted and centred, as the
 * scale from room to canvas pixels, the room point that lands on the canvas centre, and the canvas centre.
 */
export function screenFit(scene: Scene, canvas: { width: number; height: number }, view?: View): { scale: number; centre: Point; origin: Point } {
  const window = view ? view.window : { x: 0, y: 0, w: scene.size.width, h: scene.size.height };
  return {
    scale: view ? Math.max(canvas.width / window.w, canvas.height / window.h) : 1,
    centre: { x: window.x + window.w / 2, y: window.y + window.h / 2 },
    origin: { x: canvas.width / 2, y: canvas.height / 2 },
  };
}

/**
 * Where the view is centred at `t` along a path of points: eased (smoothstep) from each point to the next,
 * and from the last round to the first by the end of the loop, so the loop closes on itself.
 */
export function pathAt(path: { at: number; x: number; y: number }[], loop: number, t: number): Point {
  if (path.length === 0) return { x: 0, y: 0 };
  const time = mod(t, loop);
  const points = [...path].sort((p, q) => p.at - q.at);
  const next = points.findIndex((p) => p.at > time);
  const from = next <= 0 ? points[points.length - 1] : points[next - 1];
  const to = next < 0 ? points[0] : points[next];
  const start = next === 0 ? from.at - loop : from.at;
  const end = next < 0 ? to.at + loop : to.at;
  const span = end - start;
  const f = span <= 0 ? 0 : (time - start) / span;
  const e = f * f * (3 - 2 * f);
  return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
}

const samplers = new WeakMap<object, ReturnType<typeof pathSampler>>();

/** The curve table of a path motion, built once per motion: `poseAt` runs every frame. */
function pathSamplerOf(m: Extract<Motion, { kind: "path" }>): ReturnType<typeof pathSampler> {
  let sampler = samplers.get(m);
  if (!sampler) {
    sampler = pathSampler(m.points, m.closed ?? true);
    samplers.set(m, sampler);
  }
  return sampler;
}

/** A layer's own movement at time `t`, before the camera moves it with its depth. */
export function poseAt(scene: Scene, layer: Layer, t: number): Pose {
  const pose: Pose = { dx: 0, dy: 0, rotate: 0, scaleX: 1, scaleY: 1, alpha: 1, billow: null };
  for (const [i, m] of (layer.motions ?? []).entries()) {
    if (m.kind === "flicker") {
      const n = flickerOf(scene, layer.id, i)(t);
      pose.scaleY *= 1 + m.amount * n;
      pose.scaleX *= 1 - m.amount * 0.4 * n;
      pose.rotate += m.amount * 0.6 * flickerOf(scene, layer.id, i + 101)(t);
      pose.alpha *= 1 - m.amount * 0.5 * (0.5 - 0.5 * n);
      continue;
    }
    const a = TAU * loopFrequency(scene.loop, m.period) * t;
    if (m.kind === "billow") {
      pose.billow = { amount: m.amount, phase: a % TAU, waves: m.waves ?? 1 };
      continue;
    }
    if (m.kind === "path") {
      // A path with fewer than two points (one saved mid-drawing) has nowhere to go: the part stands still rather
      // than the whole nook failing to draw, since scenes are stored as the studio left them.
      if (m.points.length < 2) continue;
      // `closed` defaults to true: the documented default, a path that runs round.
      const at = pathSamplerOf(m)((a / TAU + (m.phase ?? 0)) % 1);
      pose.dx += at.x;
      pose.dy += at.y;
      if (m.turn) pose.rotate += at.angle;
      continue;
    }
    const b = a + (m.phase ?? 0) * TAU;
    if (m.kind === "spin") {
      // Taken round one turn: the same on screen, but an angle that grew by whole turns every loop never repeated
      // exactly, and on a TV left playing for hours it would grow without bound.
      const turn = b % TAU;
      pose.rotate += m.reverse ? -turn : turn;
    }
    else if (m.kind === "sway") pose.rotate += ((m.angle * Math.PI) / 180) * Math.sin(b);
    else if (m.kind === "bob") pose.dy += m.dy * Math.sin(b);
    else {
      pose.dx += m.dx * Math.sin(b);
      pose.dy += m.dy * Math.sin(2 * b);
    }
  }
  return pose;
}

/**
 * How far a hanging cloth's row at `f` (0 at the fixed edge, 1 at the free end) is pushed sideways: nothing at
 * the rod, most at the hem, as a wave that travels down the cloth so the hem follows the middle a moment late.
 */
export function billowOffset(billow: NonNullable<Pose["billow"]>, f: number): number {
  return billow.amount * Math.pow(f, 1.5) * Math.sin(billow.phase - billow.waves * Math.PI * f);
}

/**
 * Where a point of a part laid on a receding wall ends up vertically: `f` is how far across the part it is
 * (0 at the near, left edge, 1 at the far edge) and `y` its height; the eye level stays put and everything
 * else closes in on it toward the far edge.
 */
export function onPlane(plane: { horizon: number; far: number }, f: number, y: number): number {
  return plane.horizon + (y - plane.horizon) * (1 + (plane.far - 1) * f);
}

/** The flicker signal of a layer's `index`th motion: what a flame does, and what its light follows. */
export function flickerOf(scene: Scene, layerId: string, index: number): (t: number) => number {
  const layer = layersOf(scene).find((l) => l.id === layerId);
  const m = layer?.motions?.find((x) => x.kind === "flicker");
  const speed = m?.kind === "flicker" ? m.speed : 3;
  return loopNoise(scene.loop, speed, scene.seed + hashString(layerId) + index * 7919);
}

/** How bright a light is at `t`, 0..1.2 or so: steady, or wavering with the flame it follows. */
export function lightAt(scene: Scene, light: Extract<Effect, { kind: "light" }>, t: number): number {
  if (!light.follows) return light.intensity;
  const layer = layersOf(scene).find((l) => l.id === light.follows);
  const index = layer?.motions?.findIndex((m) => m.kind === "flicker") ?? -1;
  if (index < 0) throw new Error(`Light at ${light.at.x},${light.at.y} follows "${light.follows}", which has no flicker.`);
  return light.intensity * (1 + 0.18 * flickerOf(scene, light.follows, index)(t));
}

export type Wisp = {
  x: number;
  y: number;
  radius: number;
  alpha: number;
};

/**
 * The wisps of a steam effect alive at `t`. Wisp i is born at a seeded moment in the loop and lives `life`
 * seconds; its age is taken modulo the loop, so the wisps alive at the end of a loop are the ones alive at
 * its start and the steam never resets.
 */
export function steamAt(scene: Scene, steam: Extract<Effect, { kind: "steam" }>, t: number, index = 0): Wisp[] {
  const rand = seeded(scene.seed + 31 * (index + 1));
  const wisps: Wisp[] = [];
  for (let i = 0; i < steam.count; i++) {
    const born = ((i + rand() * 0.6) / steam.count) * scene.loop;
    const sway = rand() * TAU;
    const lean = rand() - 0.5;
    const age = mod(t - born, scene.loop);
    if (age >= steam.life) continue;
    const f = age / steam.life;
    // Rises fast at first and slows as it cools. Every wisp follows one curl that sways as it climbs (twice a
    // loop), so together they read as one plume rather than a scattered cloud; each strays a little from it.
    const rise = steam.rise * (1 - (1 - f) * (1 - f));
    const curl = Math.sin((TAU * 2 * t) / scene.loop - f * 4);
    const wander = steam.spread * f * (0.75 * curl + 0.35 * lean + 0.15 * Math.sin(sway + f * 5));
    // A quick fade in, so the plume starts at the spout rather than a hand above it.
    const fade = Math.min(1, f / 0.05) * (1 - f) * (1 - f);
    wisps.push({
      x: steam.at.x + wander,
      y: steam.at.y - rise,
      radius: steam.size[0] + (steam.size[1] - steam.size[0]) * f,
      alpha: steam.opacity * fade,
    });
  }
  return wisps;
}

export type Mote = {
  x: number;
  y: number;
  radius: number;
  alpha: number;
};

/** Dust in the light: each mote drifts on its own slow closed path inside the area and twinkles as it turns. */
export function motesAt(scene: Scene, motes: Extract<Effect, { kind: "motes" }>, t: number, index = 0): Mote[] {
  const rand = seeded(scene.seed + 977 * (index + 1));
  const { x, y, w, h } = motes.area;
  return Array.from({ length: motes.count }, () => {
    const cx = x + rand() * w;
    const cy = y + rand() * h;
    const k = 1 + Math.floor(rand() * 2);
    const p = rand() * TAU;
    const a = (TAU * k * t) / scene.loop + p;
    const r = motes.size[0] + rand() * (motes.size[1] - motes.size[0]);
    const twinkle = 0.55 + 0.45 * Math.sin(2 * a + rand() * TAU);
    return {
      x: cx + Math.sin(a) * w * 0.06,
      y: cy + Math.sin(2 * a) * h * 0.03 - Math.cos(a) * h * 0.02,
      radius: r,
      alpha: motes.opacity * twinkle,
    };
  });
}

/**
 * Where a layer at `depth` is shifted and scaled by the camera, relative to the frame's centre: the far
 * moves less, the near more. A layer at depth 1 moves with the camera exactly.
 */
export function parallax(camera: Camera, depth: number): { dx: number; dy: number; scale: number } {
  // Measured from the focus: a part at it holds still, one in front moves with the camera, one behind against it.
  const d = depth - (camera.focus ?? 0);
  return { dx: camera.dx * d, dy: camera.dy * d, scale: 1 + (camera.scale - 1) * d };
}

/**
 * The window edges a layer leaves uncovered at the camera's furthest reach, in pixels (0 = covered). The plate
 * must cover the window (the whole frame by default) at every moment, or the drift shows the black behind it.
 * With `tilt` it also takes the viewer looking to each corner of the room.
 */
export function uncovered(
  scene: Scene,
  layer: Layer,
  image: { width: number; height: number },
  samples = 240,
  opts: { window?: Rect; tilt?: boolean } = {},
): number {
  const height = (layer.width * image.height) / image.width;
  const win = opts.window ?? { x: 0, y: 0, w: scene.size.width, h: scene.size.height };
  const tilts: Point[] = opts.tilt
    ? [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: 1, y: 1 }]
    : [{ x: 0, y: 0 }];
  let worst = 0;
  for (let i = 0; i < samples; i++) {
    const t = (i / samples) * scene.loop;
    for (const tilt of tilts) {
      const view = opts.window || opts.tilt ? { window: win, tilt } : undefined;
      const p = parallax(cameraAt(scene, t, view), layer.depth);
      const cx = win.x + win.w / 2;
      const cy = win.y + win.h / 2;
      const left = cx + (layer.at.x - layer.anchor.x * layer.width - cx) * p.scale + p.dx;
      const top = cy + (layer.at.y - layer.anchor.y * height - cy) * p.scale + p.dy;
      const right = left + layer.width * p.scale;
      const bottom = top + height * p.scale;
      worst = Math.max(worst, left - win.x, top - win.y, win.x + win.w - right, win.y + win.h - bottom);
    }
  }
  return Math.max(0, worst);
}

export function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function hashString(s: string): number {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}
