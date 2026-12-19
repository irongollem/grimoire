/*
 * How much a recipe may hold of the DM's hand-drawn roads, walls, bridges and districts (#1456). The parser drops
 * what is over, and the editor refuses it before it is made, so a recipe in `locations.map_recipe` stays bounded
 * whoever wrote it. Counts are of features of one kind; the point budget is shared by all of them.
 */

export const MAX_DRAWN_ROADS = 64;
export const MAX_DRAWN_WALLS = 16;
export const MAX_DRAWN_BRIDGES = 32;
export const MAX_DRAWN_DISTRICTS = 64;
/** Points in one road, wall or district ring. */
export const MAX_DRAWN_POINTS = 500;
/** Points in all the features of one recipe (a bridge is two); features past this are dropped, in order. */
export const MAX_RECIPE_DRAWN_POINTS = 4_000;
/** Metres between a bridge's two ends. */
export const MAX_BRIDGE_SPAN = 400;
