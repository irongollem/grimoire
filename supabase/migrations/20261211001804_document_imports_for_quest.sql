-- A page pasted into the create-quest flow is meant to become a quest, and the extraction did not know it.
--
-- The quest page's "paste a page" door (QuestPasteImportPanel) stages the same `document_imports` row as the book
-- importer and runs the same extraction, whose prompt sorts a page into kinds on its own judgement. A chapter that
-- reads like a keyed site (a ring of thrones, rooms J1 to J5, a puzzle, a fight on the way out) came back as
-- locations, monsters and items with no quest, and the DM was told the page "doesn't look like it contains a quest"
-- on the one screen where they had said it does. `for_quest` carries that intent to `import-extract`, which then asks
-- for the page as one quest.
--
-- 1. Where does this fact live today? Nowhere: the row does not record which door staged it, and the edge function
--    reads only the row (a request-body hint would be lost on a restart from Bring in a book).
-- 2. Why can no existing table hold it? It is one fact about one import, read with the row by the same reader, the
--    same shape as `own_writing` beside it.
-- 3. What does it replace? Nothing.

alter table public.document_imports
  add column for_quest boolean not null default false;

comment on column public.document_imports.for_quest is
  'Staged from the create-quest flow: the extraction returns the page as one quest (import-extract buildInstruction).';
