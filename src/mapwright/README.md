# Mapwright

The procedural town and land maker (epic #1456, design 12; the record is in
[cartographer.md](../../context/features/cartographer.md#design-record-mapwright)). A second map maker beside the
Cartographer, not a mode of it. So far this slice is the kernel: no generator, screen or schema.

`public/types.ts` holds the stored and shared shapes (seed, points, views, strokes, pins, growth time). Nothing
outside the slice reads it yet.

## Space and detail

- Metres from the recipe's own origin (the sheet's centre), x east, y south, for town and land alike. A child
  place's window is a `View` (centre and width) in the ancestor's coordinates.
- Level of detail is an integer `lod`: a sample every 2^lod m, on nodes at multiples of that from the origin
  (`lib/lattice.ts`). Noise is built like midpoint displacement (`lib/noise.ts`): octave j gives the nodes new at
  level j a value of their own and adds exactly 0 on the coarser level's nodes, so a level's nodes keep their
  value at every finer level. Between those nodes a coarse level is off by at most `Terrain.residual(lod)`.
- A view never enters a computation that makes structure.

## What must stay true

- **Randomness is keyed by (seed, stage, x, y, extra)** (`lib/hash.ts`), never drawn in sequence. Renaming a
  stage redraws every map.
- **Precedence is brush, pins, sliders, seed** (`lib/terrain.ts`), so everything the seed proposes is worked out
  *before* the pins and strokes run. A generator that proposes more (climate, a continent's outline, a valley)
  passes `compileTerrain(spec, propose)`, and features it proposes as strokes (a town's river) go in
  `spec.proposed`. Added on top of `Terrain.at()` it would outrank the brush.
- **A proposal may be any function of one point**: of a finished noise sum, min, max, lerp, a remap, a ridge.
  Never of neighbouring samples, and never a domain warp or a per-octave fold, which move an octave's zeros off
  the nodes.
- **Same bits on every machine.** `lib/` and `public/` use `+ - * /`, `Math.sqrt` (every engine rounds it
  exactly), the rounding and integer functions, `lib/trig.ts` for angles and `lib/transcendental.ts` for exp, ln,
  pow and hypot. No other transcendental, `**`, `Math.random`, clock or locale. `lib/determinism.test.ts` scans for them and pins the output.

## Using it

- A `Stroke` is one brush shape of several pen paths: the union for an area, one run after another for a river.
  A later mark wins, in the ground and in the courses alike.
- `compileTerrain(spec, propose?)` gives point samples and windows. River strokes come back as `courses`, in
  pieces where a higher-ranking mark painted over them.
- `findPath` routes over a `CostField` on the whole lattice; `within` is the sheet and is required.
- `terrainCost(terrain, spec, lod)` is the cost as data: slope, water (rivers are seen even when narrower than a
  step), ground kinds, and overlay lines that make a road cheaper or a wall impassable. A generator wraps it for
  its own rules.
- `flood(request)` spreads from many seeds over a finite lattice: drainage and flow, or realm borders.
- `createKernelClient()` runs window and path jobs in a worker. A proposal is a function and cannot cross, so a
  generator that has one runs its own job. There is no cancel; drop a stale reply.

## Not here yet

A mountain channel, and any rule for what appears at which scale.
