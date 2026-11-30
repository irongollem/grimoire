import { describe, expect, it } from "vitest";
import { sensesStatedIn, withStatedSenses } from "./traitSenses";

const doc = (...texts: string[]) =>
  JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: texts.map((text) => ({ type: "text", text })) }] });
const dark = (feet: number) => [{ kind: "sense", sense: "darkvision", feet }];

describe("sensesStatedIn: the phrasings the library uses", () => {
  // Bug caught: reading darkvision by the trait's name, which gave "Ember Sight" and "Moonlit Eyes" nothing.
  it("reads the 2024 phrasing from a Tiptap document, under any trait name", () => {
    expect(sensesStatedIn(doc("You have Darkvision with a range of 60 feet."))).toEqual(dark(60));
    expect(sensesStatedIn(doc("You have Darkvision with a range of 120 feet."))).toEqual(dark(120));
  });

  it("reads the 2014 and plain phrasings", () => {
    expect(sensesStatedIn("You can see in dim light within 60 feet of you as if it were bright, thanks to your darkvision.")).toEqual(dark(60));
    expect(sensesStatedIn("Your darkvision has a radius of 120 feet.")).toEqual(dark(120));
    expect(sensesStatedIn("Darkvision 60 ft.")).toEqual(dark(60));
    expect(sensesStatedIn("You have darkvision out to 90-foot range.")).toEqual(dark(90));
  });

  // The old parser lost a range whose number carried a mark of its own, because the unit sat in another text node.
  it("reads a range whose number carries a mark of its own", () => {
    expect(sensesStatedIn(doc("You have darkvision to ", "60", " feet."))).toEqual(dark(60));
  });

  it("reads the other senses the text states plainly", () => {
    expect(sensesStatedIn("You have blindsight with a range of 10 feet. You have tremorsense out to 30 feet. Truesight 15 ft.")).toEqual([
      { kind: "sense", sense: "blindsight", feet: 10 },
      { kind: "sense", sense: "tremorsense", feet: 30 },
      { kind: "sense", sense: "truesight", feet: 15 },
    ]);
  });

  it("takes the larger range when the text states two", () => {
    expect(sensesStatedIn("You have darkvision to 60 feet. Superior: your darkvision reaches 120 feet.")).toEqual(dark(120));
  });

  // Bug caught: a number from another sentence (a speed, a spell range) read as the sense's range.
  it("gives nothing for a mention with no range of its own", () => {
    expect(sensesStatedIn("You have darkvision.")).toEqual([]);
    expect(sensesStatedIn("You have darkvision. Your speed is 30 feet.")).toEqual([]);
    expect(sensesStatedIn("You see well in the dark within 60 feet.")).toEqual([]);
    expect(sensesStatedIn(null)).toEqual([]);
  });
});

describe("a trait named for the sense", () => {
  const srd = "You can see in dim light within 60 feet of you as if it were bright light, and in darkness as if it were dim light.";

  // Bug caught: the 2014 SRD's "Darkvision" never says the word in its prose, so the sentence-only reader gave every 2014
  // elf, dwarf and gnome no sense at all once the old columns were gone.
  it("takes its range from the prose when the words never name the sense", () => {
    expect(sensesStatedIn(srd, "Darkvision")).toEqual(dark(60));
    expect(sensesStatedIn(srd)).toEqual([]);
    expect(withStatedSenses({}, srd, "Darkvision").passive).toEqual(dark(60));
  });

  it("sets nothing when the name says the sense but the prose gives no range", () => {
    expect(sensesStatedIn("You can see in the dark.", "Darkvision")).toEqual([]);
  });

  it("does not let a name override a range the words already state", () => {
    expect(sensesStatedIn("Superior Darkvision. Your darkvision has a radius of 120 feet.", "Superior Darkvision")).toEqual(dark(120));
  });
});

describe("withStatedSenses", () => {
  it("adds the senses beside the effects a row already has, once", () => {
    const size = { kind: "size", purpose: "carry", steps: 1 } as const;
    const once = withStatedSenses({ passive: [size] }, "Darkvision 60 ft.");
    expect(once.passive).toEqual([size, ...dark(60)]);
    expect(withStatedSenses(once, "Darkvision 60 ft.")).toBe(once);
  });

  it("leaves mechanics with no statement exactly as they were", () => {
    const mechanics = {};
    expect(withStatedSenses(mechanics, "Keen eyes.")).toBe(mechanics);
  });
});
