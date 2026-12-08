import { describe, expect, it } from "vitest";
import { appearanceOf, isAppearanceOf, maskNames, mentionsName } from "./acquaintance";

describe("appearanceOf", () => {
  it("says a woman, a man or a person by the pronouns, with the species lowered", () => {
    expect(appearanceOf({ pronouns: "she/her", species: "Halfling" })).toBe("a halfling woman");
    expect(appearanceOf({ pronouns: "he/him", species: "Dwarf" })).toBe("a dwarf man");
    expect(appearanceOf({ pronouns: "they/them", species: "Gnome" })).toBe("a gnome person");
    expect(appearanceOf({ pronouns: null, species: "Gnome" })).toBe("a gnome person");
  });

  it("reads the first of several pronouns, so she/they is a woman", () => {
    expect(appearanceOf({ pronouns: "She/They", species: "Tiefling" })).toBe("a tiefling woman");
  });

  it("says an before a vowel, or the stranger reads as broken English in every call", () => {
    expect(appearanceOf({ pronouns: "he/him", species: "Elf" })).toBe("an elf man");
    expect(appearanceOf({ pronouns: "she/her", species: "Orc" })).toBe("an orc woman");
  });

  it("falls back to a stranger when the sheet names no species, however it is blank", () => {
    expect(appearanceOf({ pronouns: "she/her", species: null })).toBe("a stranger");
    expect(appearanceOf({ pronouns: "she/her", species: "  " })).toBe("a stranger");
  });
});

describe("mentionsName", () => {
  it("finds the whole name or its first word as a whole word, in any case", () => {
    expect(mentionsName("I'm WREN, pleased.", "Wren Ashfield")).toBe(true);
    expect(mentionsName("Wren Ashfield, is it?", "Wren Ashfield")).toBe(true);
    expect(mentionsName("Wren's cloak", "Wren Ashfield")).toBe(true);
  });

  it("does not find a name inside another word or only its surname", () => {
    expect(mentionsName("Wrenfield waits.", "Wren Ashfield")).toBe(false);
    expect(mentionsName("Ashfield waits.", "Wren Ashfield")).toBe(false);
  });
});

describe("maskNames", () => {
  const wren = { id: "w", name: "Wren Ashfield", pronouns: "she/her", species: "Halfling" };
  const bo = { id: "b", name: "Bo", pronouns: "he/him", species: "Elf" };

  it("replaces the full name and the first word, every time, and only for the faces given", () => {
    expect(maskNames("Wren Ashfield nods. Wren sits. Bo waits.", [wren])).toBe("a halfling woman nods. a halfling woman sits. Bo waits.");
  });

  it("leaves a word that only contains the name", () => {
    expect(maskNames("The Wrenfield road.", [wren])).toBe("The Wrenfield road.");
  });

  it("masks several faces in one pass", () => {
    expect(maskNames("Bo and Wren", [wren, bo])).toBe("an elf man and a halfling woman");
  });
});

describe("isAppearanceOf", () => {
  const wren = { id: "w", name: "Wren Ashfield", pronouns: "she/her", species: "Halfling" };
  it("matches the phrase however it is cased or punctuated, and nothing else", () => {
    expect(isAppearanceOf("A Halfling woman.", wren)).toBe(true);
    expect(isAppearanceOf("a dwarf man", wren)).toBe(false);
  });
});
