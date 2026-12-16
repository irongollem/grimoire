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
  (`lib/lattice.ts`). Noise octave j is exactly 0 on multiples of 2^j m (`lib/noise.ts`), so a level's nodes keep
  their value at every finer level. Between those nodes a coarse level is off by at most `Terrain.residual(lod)`.
- A view never enters a computation that makes structure.

## What must stay true

- **Randomness is keyed by (seed, stage, x, y, extra)** (`lib/hash.ts`), never drawn in sequence. Renaming a
  stage redraws every map.
- **Precedence is brush, pins, sliders, seed** (`lib/terrain.ts`), so everything the seed proposes is worked out
  *before* the pins and strokes run. A generator that proposes more (climate, a continent's outline, mountain
  ground) adds it there. Added on top of `Terrain.at()` it would outrank the brush.
- **A proposal may be any function of one point**: of a finished noise sum, min, max, lerp, a remap, a ridge.
  Never of neighbouring samples, and never a domain warp or a per-octave fold, which move an octave's zeros off
  the nodes.
- **Same bits on every machine.** `lib/` and `public/` use `+ - * /`, `Math.sqrt` (every engine rounds it
  exactly), the rounding and integer functions, and `lib/trig.ts` for angles. No other transcendental, `**`,
  `Math.random` or clock. `lib/determinism.test.ts` scans for them and pins the output.

## Using it

- `compileTerrain(spec)` gives point samples and windows. River strokes come back as `courses`.
- `findPath` routes over a `CostField` on the whole lattice; `within` is the sheet. A multiplier below 1 counts
  as 1, so to make a built road cheap, leave it at 1 and raise the ground round it.
- `terrainCost(terrain, spec, lod)` is the cost as data; a generator wraps it for its own rules.
- `createKernelClient()` runs window and path jobs in a worker. There is no cancel; drop a stale reply.

## Not here yet

Flow accumulation and drainage (a flood over the whole lattice, for the land generator), a mountain channel, a
spatial bias for a continent's outline, and any rule for what appears at which scale.
