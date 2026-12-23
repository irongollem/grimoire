// The AI map styler's prompt (`style-map`). Lives here rather than in the
// function so vitest can hold it: the prompt is what decides whether a render
// keeps the DM's layout, and no gate sees a regression in it otherwise.

const WATERMARK = "a small 'dungeongrimoire.com' text watermark in the bottom-right corner";

/**
 * Said first, because the model weighs the start of a prompt most. The
 * isometric preset opts out: re-projecting the layout is what it is for.
 */
const KEEP_LAYOUT =
  "Repaint this top-down map image in the style below without changing its layout: every wall, door, stair and room outline stays exactly where the input image draws it, at the same size and position. Do not add rooms, walls, corridors or buildings the input does not have, and do not add a title, banner or cartouche. The small white words on the input are notes saying what belongs where: paint those things, and do not write the words.";

/**
 * The walls are the DM's and stay put; the furniture is a sketch of intent.
 * Drawn from a tile palette, it comes in a few fixed facings and identical
 * copies, and the model painted both literally: chairs turned away from the
 * table they stood at, and two crates of pots side by side kept as two
 * copies of one crate instead of one wider stack (the maintainer, styling
 * the demo's inn, 8 Nov 2026). Asking for "a real room" was not enough: the
 * next render still kept stools with their backs to the bar and two barrel
 * stamps as two piles (9 Nov 2026), because "without changing its layout"
 * read as covering the furniture too. So the layout is scoped to the
 * architecture and the two cases are named. Each piece keeps its squares,
 * since tokens stand on that grid; how it faces and how repeats read is the
 * model's call.
 */
const INTERPRET_PROPS =
  "The layout means the architecture only. The furniture and props are a rough placement sketch made from a few reused stamps, often turned the wrong way, so do not copy them literally: keep each thing on the same squares, but repaint it the way a real room would have it. Every chair, stool and bench faces the table, counter or hearth it stands at; if one in the input has its back to its table or counter, turn it around. Where the same prop repeats on neighbouring squares, such as two piles of barrels side by side, paint one larger pile filling all of those squares instead of separate copies. No two repeated items should look identical.";

/**
 * Every preset, the isometric one included. The app lays its own grid over a styled map at play, so a grid painted into the
 * picture competes with it: two sets of lines that never quite agree. Models add one unasked, because "battle map" is mostly
 * gridded pictures, and they repaint any cell lines they can see in the input (the old tile floors drew a square per cell).
 * Seen on a styled Sugarwell map, 15 Oct 2026, where lines ran even through the plain black padding around the building.
 */
const NO_GRID =
  "Do not draw a grid, cell lines, squares or any measuring marks anywhere in the picture, and do not paint floors as square tiles that line up into a grid; the app overlays its own grid.";

// Style words only, never a publisher's product or house art: asking the model
// to imitate a named book is asking it to reproduce someone's trade dress.
export const PRESET_PROMPTS: Record<string, string> = {
  playable:
    "modern illustrated dungeon map, warm candlelight color palette, clean readable encounter zones, detailed environmental dressing, contemporary painted fantasy tabletop illustration",
  explorer:
    "weathered field sketch on aged crinkled parchment, brown ink and pencil strokes, hand-written margin annotations, compass rose, cartographic imperfections as if drawn from memory mid-expedition",
  isometric:
    "isometric 3D dungeon cutaway, axonometric projection, painted stone walls and wooden floors, deep dramatic shadows, painted fantasy adventure interior illustration, may reinterpret room layout in 3D perspective",
  tactical:
    "tactical battle map, bold encounter zone outlines, numbered encounter areas, high-contrast surface textures, plain neutral background, optimised for Foundry VTT and Roll20 display",
  tome:
    "medieval illuminated manuscript page, intricate decorative parchment border, gilded drop-cap details, scriptorium brown ink illustration with subtle gold leaf accents, monastic cartography style",
  woodcut:
    "woodcut print on aged paper, bold black ink lines, cross-hatching for shadows and depth, stark limited ink palette, 15th century cartographic broadside style",
};

/** A rolled Mapwright map, painted over its bare sheet. Absent means a Cartographer site map. */
export type MapPaintSubject = "town" | "land";

/**
 * Said first. A rolled map's pins sit on the drawn geography, so it has to stay
 * where it was. A town or land has no rooms or furniture, so none of the site rules apply.
 */
const KEEP_GROUND =
  "Repaint this top-down map without changing its layout: every coast, river, lake, road, street, wall, bridge and building stays exactly where the input image draws it, at the same size and position. Add none and remove none. Keep a straight-down view, never isometric or in perspective, and paint all the way to every edge.";

// The app draws the names and the sheet's furniture back on afterwards. No
// signature line either: decision 2 of the Mapwright paint finish.
const NO_LETTERS =
  "Do not put any text, letters, numbers, labels, title, banner, compass, scale bar, border, frame, signature or logo anywhere in the picture.";

/** For every look, the DM's own words included: maps are hand drawn, never a diagram. */
const HAND_PAINTED =
  "Keep it hand painted and true to nature, with irregular organic shapes and textures, never a schematic, diagram or flat vector graphic.";

// Style words only, as for PRESET_PROMPTS below. The client reads the ids and labels through @edge-shared.
export const MAP_PAINT_LOOKS = [
  { id: "painted", label: "Painted", style: "hand-painted gouache map, natural colours, true to nature" },
  { id: "watercolour", label: "Watercolour", style: "hand-painted watercolour map, soft washes on textured paper" },
  { id: "chart", label: "Old chart", style: "aged antique chart, hand-drawn ink line with muted washes on old paper" },
] as const;

export type MapPaintLookId = (typeof MAP_PAINT_LOOKS)[number]["id"];

function buildPaintPrompt(lookId: string, mapName: string, suffix: string | null | undefined): string {
  const look = MAP_PAINT_LOOKS.find((l) => l.id === lookId) ?? MAP_PAINT_LOOKS[0];
  const parts = [KEEP_GROUND, NO_LETTERS, HAND_PAINTED];
  if (mapName.trim()) parts.push(`The place: ${mapName.trim()}.`);
  parts.push(`Style: ${look.style}.`);
  if (suffix?.trim()) parts.push(suffix.trim());
  parts.push(NO_GRID);
  return parts.join(" ");
}

export function buildMapStylePrompt(
  presetId: string,
  mapName: string,
  mapDescription: string | null | undefined,
  suffix: string | null | undefined,
  subject?: MapPaintSubject,
): string {
  // A town or land takes a MAP_PAINT_LOOKS id as its preset, and no description.
  if (subject) return buildPaintPrompt(presetId, mapName, suffix);
  const preset = PRESET_PROMPTS[presetId] ? presetId : "playable";
  const parts: string[] = [];
  if (preset !== "isometric") parts.push(KEEP_LAYOUT, INTERPRET_PROPS);
  // Named as the subject, not left as a bare phrase: on its own the name read
  // as lettering to paint, and came back as a title banner.
  if (mapName.trim()) parts.push(`The place: ${mapName.trim()}.`);
  if (mapDescription?.trim()) parts.push(mapDescription.trim());
  parts.push(`Style: ${PRESET_PROMPTS[preset]}.`);
  parts.push(NO_GRID);
  if (suffix?.trim()) parts.push(suffix.trim());
  parts.push(`Add ${WATERMARK}.`);
  return parts.join(" ");
}
