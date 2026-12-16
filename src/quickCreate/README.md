# Quick create

The DM's sheet for jotting something down mid-session: a name, one line and optionally a place, filed as an NPC,
quest, note, encounter or location without leaving the page (#1437). Everything it files starts hidden from players.
The typed line goes to a DM-only column for an NPC, quest, encounter and location. A note has no such column: its line
is the note's `content`, hidden by the note's audience and shown to players once the note is shared.

## Public surface

| Export | Read by |
| --- | --- |
| `public/useQuickCreate.ts` (`useQuickCreate`, `QuickCreateType`, `QuickCreateRequest`) | `DmBottomNav`, `DmNavMoreSheet`, `QuickCreateWidget`, `LookupPanel`, `ListCreateButton` and `useBarCreate` (the type), `DefaultLayout` |
| `public/components/QuickCreateSheet.vue` | `DefaultLayout`, which mounts it on the first open |

## Inside

- `lib/quickCreateKinds.ts`: each type's label, quota resource, section, create route and placeholder.
- `lib/quickCreatePayloads.ts`: the rows filed. The encounter's starts from `lib/encounters/blankEncounter.ts`, shared
  with `useStartFight`.
- `composables/useQuickCreateSubmit.ts`: quota check, insert, toast and paywall.

"Full form" on a sheet with a name files the record first and opens its editor. With no name it runs the create the
current page lent (`fullForm`) while the type is still the one it asked for, and otherwise goes to the type's own
create route. A save never navigates.
