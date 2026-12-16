import { describe, expect, it } from "vitest";
import { TRINKET_NAME_LIMIT, trinketItem, trinketName } from "./trinketItem";

const part = (value: string) => [{ key: "trinket", label: "Trinket", value, source: null, rollable: true }];

describe("trinketName", () => {
  it("keeps a short line whole", () => {
    expect(trinketName("A tarnished brass whistle")).toBe("A tarnished brass whistle");
  });

  // Bug caught: the whole sentence used as an item name.
  it("cuts a long line at its first comma or semicolon", () => {
    const line = "A cracked hand mirror, wrapped in a widow's lace, that shows the viewer a slightly older face";
    expect(trinketName(line)).toBe("A cracked hand mirror");
  });

  it("cuts a long line with no comma on a word, within the limit", () => {
    const name = trinketName("A very long description of an object with no punctuation to cut it short at all ever really");
    expect(name.length).toBeLessThanOrEqual(TRINKET_NAME_LIMIT);
    expect(name.endsWith(" ")).toBe(false);
    expect("A very long description of an object with no punctuation to cut it short at all ever really".startsWith(name)).toBe(true);
  });

  // Bug caught: a first comma beyond the limit still used as the cut, giving an over-long name.
  it("falls back to a word cut when the first comma is past the limit", () => {
    const line = `${"word ".repeat(20)}, then more`;
    expect(trinketName(line).length).toBeLessThanOrEqual(TRINKET_NAME_LIMIT);
  });
});

describe("trinketItem", () => {
  // Bug caught: a rolled trinket saved as AI work (ruling Q3), or as a magic item that needs attunement.
  it("is mundane gear with the whole line as its description and no AI provenance", () => {
    const item = trinketItem(part("A cracked hand mirror, wrapped in lace"), "c1");
    expect(item).toMatchObject({ campaign_id: "c1", name: "A cracked hand mirror, wrapped in lace", item_type: "gear", rarity: "mundane", description: "A cracked hand mirror, wrapped in lace", requires_attunement: false, ai_provenance: null });
  });
});
