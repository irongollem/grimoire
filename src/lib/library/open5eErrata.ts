/**
 * Corrections to Open5e records we import, where the upstream text is wrong (#1404). Applied to the record's text before it
 * is mapped, so a re-import keeps the correction instead of writing the mistake back over the library row. Each entry
 * replaces an exact upstream passage: if Open5e fixes its record, the passage is no longer there and the record is
 * imported as it is.
 *
 * Pure; relative imports only.
 */

type TextErratum = { readonly wrong: string; readonly right: string; readonly why: string };

/** Open5e's text uses a literal backslash-n between paragraphs, so the corrections do too. */
const PARAGRAPH = "\\n\\n";

const ITEM_TEXT_ERRATA: Readonly<Record<string, TextErratum>> = {
  // Open5e's "Ioun Stone (Absorption)" carries the Fortitude stone's paragraph, and Open5e has no Fortitude record. The
  // Absorption paragraph is SRD 5.1's; the Fortitude stone is its own library row (migration
  // 20261202192245_ioun_stone_fortitude_and_absorption_apart).
  "srd_ioun-stone-absorption": {
    wrong: "**_Fortitude (Very Rare)_**. Your Constitution score increases by 2, to a maximum of 20, while this pink rhomboid orbits your head.",
    right:
      "**_Absorption (Very Rare)_**. While this pale lavender ellipsoid orbits your head, you can use your reaction to cancel a spell of 4th level or lower cast by a creature you can see and targeting only you." +
      PARAGRAPH +
      "Once the stone has canceled 20 levels of spells, it burns out and turns dull gray, losing its magic. If you are targeted by a spell whose level is higher than the number of spell levels the stone has left, the stone can't cancel it.",
    why: "Open5e pairs the Absorption name with the Fortitude stone's text (#1404).",
  },
};

/** An item record's text with any known upstream mistake corrected. */
export function correctedItemText(recordKey: string, text: string): string {
  const erratum = ITEM_TEXT_ERRATA[recordKey];
  if (erratum === undefined || !text.includes(erratum.wrong)) return text;
  return text.replace(erratum.wrong, erratum.right);
}
