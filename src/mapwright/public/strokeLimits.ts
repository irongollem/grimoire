/*
 * How much a stored brush may hold (#1456). The parser drops what is over, and the editor refuses it before it
 * is made, so a recipe in `locations.map_recipe` stays bounded whoever wrote it.
 */

/** Strokes in one recipe. */
export const MAX_STROKES = 500;
/** Pen-down paths in one stroke: the first, and one for each time it was extended. */
export const MAX_PATHS = 64;
/** Points in one path. */
export const MAX_PATH_POINTS = 500;
/** Points in all the paths of one stroke. */
export const MAX_STROKE_POINTS = 2_000;
/** Points in all the strokes of one recipe; strokes past this are dropped, in order. */
export const MAX_RECIPE_STROKE_POINTS = 20_000;
/** Metres. */
export const MAX_STROKE_RADIUS = 2_000;
