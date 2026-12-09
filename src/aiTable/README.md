# AI table

The AI table is the table where the Narrator (the AI Dungeon Master) runs the story for the campaign's owner: a door page to sit down, the story screen with its composer, rolls, voices and fights on the board, and the prep dialog that readies a campaign for it. This folder is the first vertical slice (#1327): everything only the AI table uses lives here, and the rest of the app sees it through `public/` alone.

## Folders

- `views/` holds the route views (`TableView`, `TableStartView`, `TableStoryView`); the router imports these directly.
- `components/` holds the screen: `solo/` (the bar, story, composer, roll ask, fight board and roster, cost panel, settings) and `prep/` (the campaign prep dialog).
- `composables/` holds the data access and state: sittings and their lifecycle, the conversation, speech, ambience, fight host and state, helpers, foes, attacks, the played character.
- `lib/` holds the pure logic: story reducer and scroll, resume, composer rules, rolls and check bonuses, watching, the sky, the table's icons; `fight/` holds the fight board's rules.
- `public/` holds the only files other code may import (below).

## Public surface

- `table.ts`: the play-as lens and story-record search store (Pinia id `ui:table`). Read by the party, quest, NPC, canon, location, item and player composables and views, the router and `PlayerLayout`.
- `storyRecord.ts`, `useStoryRecord.ts`, `useStoryRecordWrites.ts`, `useFactAbout.ts`, `SoloCorrectDialog.vue`: the story record the Narrator keeps. The Canon reads and corrects it through these (`useTableFacts`, `useFactReview`, `TableAddedSection`, `TableFactRow`, the canon libs).
- `placeMap.ts`: pure place-tree helpers shared with the edge functions (`supabase/functions/agent-turn/mapMakeIo.ts` and `partyMoveIo.ts` import it by relative path, so its own imports stay relative and edge-safe).
- `foeLine.ts`: the moments a foe speaks at. `supabase/functions/agent-turn/turnBody.ts` keeps its own copy, and `turnBody.test.ts` imports this one to hold the two equal.
- `voiceLines.ts`: the voice-line vocabulary (`VoicePart`, `SpokenLine`, `NO_VOICES`). `src/composables/voices/useTableVoice.ts` speaks them, and the slice's own speech composable and bar use them too.

Voice playback (`useTableVoice`, `useTableNarratorVoice`, `lib/voices/voiceCost`) and `narratorProvenance` are not in the slice: the Familiar, the admin voice panel, note reading and the AI badge use them too.

## Rules

A module outside `src/aiTable/` may not import from it except `src/aiTable/public/`; `src/router/routes.ts` may also import `src/aiTable/views/`. `npm run arch:graph` enforces it for every slice (`slice-boundary`, `slice-boundary-between-slices`, `slice-boundary-router`). dependency-cruiser skips `*.test.ts`, so `src/sliceBoundary.test.ts` holds tests (imports and `vi.mock` paths) to the same rule. The Map Table (`src/components/table/`, `src/lib/table/`, `useTableChannel`) is a different feature and stays outside.
