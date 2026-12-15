# Hide AI art

A viewer's switch that stops any picture we know is AI-made from being painted on their screen (#1178). It is for the person who does not want to look at AI art whatever the label says; switching the label off (`useAiLabelPrefs`) is the opposite of what they want. A hidden picture falls back to whatever its surface shows for a record with no picture. Nothing changes in storage, for the DM who generated the art, or for anyone else at the table.

Pairs with [low-art.md](low-art.md) (#1179): low art removes every record picture and sets layouts for text; this removes only AI-made pictures, but from every surface.

## The switch

- `useHideAiArt()` (`src/composables/ai/useHideAiArt.ts`) returns `hideAiArt`, `setHideAiArt`, `artState(url)` and `shownArt(url)`. Kept per device in `localStorage` (`grimoire_hide_ai_art`), off by default, like the other picture switches (#1178 decision 5: following the account would need a column; not asked for).
- It is set in the **Pictures** section (`src/components/account/PicturesSetting.vue`) on the account page and the player settings page: "Hide AI art: Hide AI-made pictures. They are hidden on your screen only."
- It is also offered beside the campaign's AI choice (`HideAiArtRow.vue`, #1449): under the slider in Settings → AI, and in the AI chooser (`AiNoticeDialog`, mode `choose`: "Bring AI to this campaign?", the second ask and the Pro re-offer), where AI is first raised. It is never a stop on the slider. The row is bound to the same switch, so it starts off and shows what the viewer already chose; it takes effect at once, whichever way they answer for the campaign.

## What counts as AI-made

The image's own record in the provenance registry (#935, `image_provenance`, read through `loadImageProvenance`), found by URL, so every size variant of one image answers alike. Any record counts, `edited` or not: a picture a person touched up after generating it is still AI-made. A URL outside the registered buckets (a bundled asset, a `blob:` preview) is never hidden. Stock placeholders (`placeholderUrl()`) are out of scope (decision 6).

## The gate

`artState(url)` answers `show`, `hide` or `wait`; `shownArt(url)` is the same answer as the URL to paint, or null. Both read one reactive map of answers shared by every caller and are safe inside a `computed` or a render loop: an unanswered image starts its lookup, and whatever read it repaints when the answer lands. Lookups go through `loadImageProvenance`, which batches a tick's asks into a call per 100 images and is the read `AiImageBadge` makes, so a picture with its chip and this gate costs one request.

**Fail closed.** With the switch on, a stored picture is not painted until its answer is in, and a failed lookup leaves it hidden (and is reported). A flash of the art before it disappears is what this viewer asked not to see. With the switch off nothing is asked and nothing waits.

**Every surface asks the same function; there is no second copy of the logic.**

- `FocalImage` gates itself, unconditionally (unlike low art's opt-in `record` prop): an AI picture is drawn as if `src` were empty, so the placeholder or nothing, and its chip and lightbox go with it. While the answer is out it paints neither picture nor placeholder, so the placeholder does not flash over a picture that turns out to be fine. This covers every list, sheet and editor built on it.
- A raw `<img>`, SVG `<image>`, `<video>`, CSS background or canvas loader passes its URL through `shownArt` and treats null exactly as "no picture". `lib/` code cannot import the composable, so its caller passes the gated URL in (`drawToken` gets a null `imageUrl`; `renderStoredDoc` takes a `shownArt` option).
- HTML the app does not render picture by picture (a Tiptap editor's document, a Scriptorium page, handout or spread) uses `useHideAiPictures(root, { wrapper })` (`src/composables/ai/useHideAiPictures.ts`): a stylesheet scoped to the root hides each refused `<img>` (by `src` or `data-original`) and its wrapper. It never writes on the `<img>`, because ProseMirror reads a style written onto its own DOM back as an edit.

## Surfaces made of a picture (decision 4)

- **A place's map picture and Picture layer:** the map draws its plan, walls, grid, tokens and fog without the picture (`BattleMapStack`, `MapStackImage`, the veil's ground, `MapTablePlainMap`, the Cartographer's reference picture). `MapStackImage` keeps a hidden primary layer in the layout with `visibility: hidden`, since its box frames the map.
- **A Book Nook:** `useShownNook` (`src/composables/bookNook/useShownNook.ts`) withholds the whole nook when its still or any scene picture (layers, a moment's "become" picture, the frame) is AI or unanswered, since one AI layer makes an AI painting. `usePlaceNook`, `AtlasPlacePicture`, `MapTablePicture` and `MapTableView` read it, so the place shows its ordinary picture and the Table its plain map.
- **A token:** the no-picture token (the initial), through `drawToken`'s existing branch.
- **The campaign group portrait, Scriptorium and Chronicle embeds, Open Book article plates:** the block collapses.

## Not hidden, on purpose

- **Exports and print.** A PDF, a printed book, a Token Forge PNG or print sheet is for other people; the switch hides pictures on this viewer's screen only. The Scriptorium's off-screen print layout, `resolveEntityEmbeds`, the Open Book PDF and the character-sheet PDF (`CharacterSheetRenderer`, `IllustratedSheet`, which are also the export panel's preview) keep their pictures. Token Forge always draws its export from the ungated entity.
- **Card Forge's PNG** is the exception that proves the rule: it is a snapshot of the card as drawn on screen (`useCardImageExport`), so it carries the card as this viewer sees it, without AI art when the switch is on. Drawing the art during the snapshot would paint it on their screen.
- **Cartographer pack tiles and admin tile-pack proofs:** library tile art, not a record's picture (the maintainer, 9 Dec 2026).
- **The classic songs page** (`src/classic/`, the iOS 12 build): out of scope (the maintainer, 9 Dec 2026). It has no registry client and does not read the switch.
- **Measuring probes** (`hidden-loader` `<img>`s, `new Image()` size probes): fetched, never painted.
