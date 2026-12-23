import { describe, expect, it } from "vitest";
import { buildMapStylePrompt, MAP_PAINT_LOOKS } from "./mapStylePrompt";

describe("buildMapStylePrompt", () => {
  it("says to keep the drawn layout before it says anything about the style, since the model weighs the start most", () => {
    const prompt = buildMapStylePrompt("playable", "The Workshop", "Four floors.", null);
    expect(prompt).toMatch(/without changing its layout/);
    expect(prompt).toMatch(/do not add a title/i);
    expect(prompt.indexOf("without changing its layout")).toBeLessThan(prompt.indexOf("Style:"));
  });

  it("leaves out a blank name, description or extra details instead of printing an empty clause", () => {
    const blank = buildMapStylePrompt("playable", "   ", "  ", "  ");
    expect(blank).not.toContain("The place:");
    expect(blank).not.toMatch(/\s{2,}/);
    expect(blank).toBe(buildMapStylePrompt("playable", "", null, undefined));
  });

  it("names the place as the subject, not as bare lettering", () => {
    expect(buildMapStylePrompt("playable", "The Workshop", null, null)).toContain("The place: The Workshop.");
  });

  it("asks for the furniture to be interpreted, not traced: chairs facing their table, side-by-side copies merged", () => {
    const prompt = buildMapStylePrompt("playable", "The Pulled Sugar Inn", null, null);
    expect(prompt).toMatch(/The layout means the architecture only/);
    expect(prompt).toMatch(/if one in the input has its back to its table or counter, turn it around/);
    expect(prompt).toMatch(/paint one larger pile filling all of those squares/);
    // Still after the walls-stay-put rule, which the model weighs most.
    expect(prompt.indexOf("without changing its layout")).toBeLessThan(prompt.indexOf("architecture only"));
  });

  it("lets the isometric preset re-project the layout", () => {
    expect(buildMapStylePrompt("isometric", "X", null, null)).not.toMatch(/without changing its layout/);
  });

  it("keeps the DM's extra details and falls back to Playable for an unknown preset", () => {
    const prompt = buildMapStylePrompt("nope", "X", null, "Workbenches full of tools.");
    expect(prompt).toContain("contemporary painted fantasy tabletop illustration");
    expect(prompt).toContain("Workbenches full of tools.");
  });

  it("forbids a painted grid in every preset, since the app overlays its own", () => {
    for (const preset of ["playable", "explorer", "isometric", "tactical", "tome", "woodcut"]) {
      const prompt = buildMapStylePrompt(preset, "X", null, null);
      expect(prompt).toMatch(/Do not draw a grid/);
      expect(prompt).not.toMatch(/gridded/);
    }
  });

  it("never names a publisher's book as the style", () => {
    for (const preset of ["playable", "explorer", "isometric", "tactical", "tome", "woodcut"]) {
      expect(buildMapStylePrompt(preset, "X", null, null)).not.toMatch(/D&D|Player's Handbook|OneDnD|5e/);
    }
  });

  it("sends a site map the same prompt, byte for byte, as before towns and lands could be painted", () => {
    expect(buildMapStylePrompt("playable", " The Workshop ", " Four floors. ", " Full of tools. ")).toBe(
      "Repaint this top-down map image in the style below without changing its layout: every wall, door, stair and room outline stays exactly where the input image draws it, at the same size and position. Do not add rooms, walls, corridors or buildings the input does not have, and do not add a title, banner or cartouche. The small white words on the input are notes saying what belongs where: paint those things, and do not write the words. The layout means the architecture only. The furniture and props are a rough placement sketch made from a few reused stamps, often turned the wrong way, so do not copy them literally: keep each thing on the same squares, but repaint it the way a real room would have it. Every chair, stool and bench faces the table, counter or hearth it stands at; if one in the input has its back to its table or counter, turn it around. Where the same prop repeats on neighbouring squares, such as two piles of barrels side by side, paint one larger pile filling all of those squares instead of separate copies. No two repeated items should look identical. The place: The Workshop. Four floors. Style: modern illustrated dungeon map, warm candlelight color palette, clean readable encounter zones, detailed environmental dressing, contemporary painted fantasy tabletop illustration. Do not draw a grid, cell lines, squares or any measuring marks anywhere in the picture, and do not paint floors as square tiles that line up into a grid; the app overlays its own grid. Full of tools. Add a small 'dungeongrimoire.com' text watermark in the bottom-right corner.",
    );
    expect(buildMapStylePrompt("isometric", "X", null, null)).toBe(
      "The place: X. Style: isometric 3D dungeon cutaway, axonometric projection, painted stone walls and wooden floors, deep dramatic shadows, painted fantasy adventure interior illustration, may reinterpret room layout in 3D perspective. Do not draw a grid, cell lines, squares or any measuring marks anywhere in the picture, and do not paint floors as square tiles that line up into a grid; the app overlays its own grid. Add a small 'dungeongrimoire.com' text watermark in the bottom-right corner.",
    );
  });
});

describe.each(["town", "land"] as const)("buildMapStylePrompt for a %s", (subject) => {
  const paint = (look: string, suffix: string | null = null) =>
    buildMapStylePrompt(look, "Saltmarsh", "A room with a chair.", suffix, subject);

  it("says to keep the geography before anything else, since the model weighs the start most", () => {
    expect(paint("painted")).toMatch(/^Repaint this top-down map without changing its layout: every coast, river/);
  });

  it("asks for no signature and carries none of the site rules about rooms and furniture", () => {
    for (const { id } of MAP_PAINT_LOOKS) {
      expect(paint(id)).not.toMatch(/watermark|dungeongrimoire|room|furniture|chair/i);
    }
  });

  it("forbids lettering and a grid, and asks for hand painting over a schematic in every look", () => {
    for (const { id } of MAP_PAINT_LOOKS) {
      const prompt = paint(id);
      expect(prompt).toMatch(/Do not put any text, letters/);
      expect(prompt).toMatch(/Do not draw a grid/);
      expect(prompt).toMatch(/hand painted and true to nature.*never a schematic/);
    }
  });

  it("paints in the chosen look and keeps the DM's direction", () => {
    const prompt = paint("watercolour", " Autumn colours. ");
    expect(prompt).toContain(`Style: ${MAP_PAINT_LOOKS[1].style}.`);
    expect(prompt).toContain("Autumn colours.");
    expect(prompt).toContain("The place: Saltmarsh.");
  });

  it("falls back to the painted look for an unknown id, a site preset included", () => {
    expect(paint("playable")).toBe(paint("painted"));
    expect(paint("constructor")).toBe(paint("painted"));
  });
});
