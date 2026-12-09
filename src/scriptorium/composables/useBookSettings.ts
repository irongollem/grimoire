/*
 * The book's own settings (title, kind, campaign, look, page size, columns,
 * numbering, footer, tags, published, page furniture), held as a draft that
 * saves itself (#1115 story 13). The chapter text is not here: each chapter
 * saves through useSaveChapter.
 *
 * Only the columns that changed are sent, compared with what was last saved,
 * never the whole row, so a field the author never touched cannot overwrite a
 * newer value from another device (#946).
 */
import { reactive, watch } from "vue";
import { useAutosave } from "@/composables/useAutosave";
import { markForSweep } from "@/scriptorium/composables/illuminatorSweep";
import { draftValueEqual } from "@/composables/useRecordDraft";
import { getCurrentUser } from "@/lib/supabase";
import { removedFurnitureUrls } from "@/scriptorium/lib/furniture/artUrls";
import { usePaintQuotaRefresh } from "@/scriptorium/composables/usePaintQuotaRefresh";
import { useUpdateScriptoriumDocument } from "@/scriptorium/public/composables/useScriptorium";
import { scriptoriumLook } from "@/scriptorium/public/lib/looks";
import { parseDressing, type Dressing } from "@/scriptorium/dressing/dressing";
import type {
  PageFurnitureItem,
  ScriptoriumDocUpdate,
  ScriptoriumDocument,
  ScriptoriumFooterStyle,
  ScriptoriumFooterTitle,
  ScriptoriumKind,
  ScriptoriumPageSize,
  ScriptoriumPaperTone,
  ScriptoriumTheme,
} from "@/scriptorium/public/types";

export interface BookSettingsDraft {
  title: string;
  kind: ScriptoriumKind;
  campaignId: string | null;
  theme: ScriptoriumTheme;
  pageSize: ScriptoriumPageSize;
  isTwoColumn: boolean;
  inkFriendly: boolean;
  showPageNumbers: boolean;
  pageNumberStart: number;
  footerText: string;
  footerTitle: ScriptoriumFooterTitle;
  footerStyle: ScriptoriumFooterStyle;
  /** Books and handouts; null is the look's own paper. */
  paperTone: ScriptoriumPaperTone | null;
  isPublished: boolean;
  tags: string[];
  furniture: PageFurnitureItem[];
  /** The page dressing (#1181); null is none. A malformed column reads as none. */
  pageDressing: Dressing | null;
}

export function toSettingsDraft(doc: ScriptoriumDocument): BookSettingsDraft {
  return {
    title: doc.title,
    kind: doc.kind,
    campaignId: doc.campaign_id,
    theme: doc.theme,
    pageSize: doc.page_size,
    isTwoColumn: doc.is_two_column,
    inkFriendly: doc.ink_friendly,
    showPageNumbers: doc.show_page_numbers,
    pageNumberStart: doc.page_number_start,
    footerText: doc.footer_text,
    footerTitle: doc.footer_title,
    footerStyle: doc.footer_style,
    paperTone: doc.paper_tone,
    isPublished: doc.is_published,
    tags: [...doc.tags],
    furniture: [...(doc.page_furniture ?? [])],
    pageDressing: parseDressing(doc.page_dressing),
  };
}

/** A pure function of its draft, so it can be run over the server copy too. */
export function settingsRow(d: BookSettingsDraft): ScriptoriumDocUpdate {
  return {
    title: d.title.trim(),
    kind: d.kind,
    campaign_id: d.campaignId,
    theme: d.theme,
    page_size: d.pageSize,
    is_two_column: d.isTwoColumn,
    ink_friendly: d.inkFriendly,
    show_page_numbers: d.showPageNumbers,
    page_number_start: d.pageNumberStart,
    footer_text: d.footerText,
    footer_title: d.footerTitle,
    footer_style: d.footerStyle,
    paper_tone: d.paperTone,
    is_published: d.isPublished,
    tags: d.tags,
    page_furniture: d.furniture,
    page_dressing: d.pageDressing,
  };
}

/** The columns of `next` that differ from `previous`. */
export function changedSettings(previous: BookSettingsDraft, next: BookSettingsDraft): ScriptoriumDocUpdate {
  const before = settingsRow(previous);
  const after = settingsRow(next);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof ScriptoriumDocUpdate)[]) {
    if (!draftValueEqual(before[key], after[key])) out[key] = after[key];
  }
  return out as ScriptoriumDocUpdate;
}

/** A theme that belongs to the kind: switching a book to a handout needs a paper, and back a book look. */
export function themeForKind(kind: ScriptoriumKind, theme: ScriptoriumTheme): ScriptoriumTheme {
  const family = kind === "handout" ? "paper" : "book";
  if (scriptoriumLook(theme).family === family) return theme;
  return kind === "handout" ? "letter" : "grimoire";
}

export function useBookSettings(doc: () => ScriptoriumDocument) {
  const { mutateAsync: update } = useUpdateScriptoriumDocument();
  const refreshPaintQuota = usePaintQuotaRefresh();
  const draft = reactive<BookSettingsDraft>(toSettingsDraft(doc()));
  let lastSaved: BookSettingsDraft = toSettingsDraft(doc());

  const autosave = useAutosave({
    draft,
    initial: () => toSettingsDraft(doc()),
    equal: (a, b) => draftValueEqual(settingsRow(a), settingsRow(b)),
    // A blank title waits: the status line says so instead of saving "".
    canSave: () => draft.title.trim() !== "",
    async save(snapshot) {
      const changed = changedSettings(lastSaved, snapshot);
      if (Object.keys(changed).length > 0) await update({ id: doc().id, update: changed });
      // Art the saved list no longer holds is only marked: a chapter may use it now, and
      // the sweep (when the editor closes) checks that before anything leaves storage.
      const removed = removedFurnitureUrls(lastSaved.furniture, snapshot.furniture, getCurrentUser()?.id);
      refreshPaintQuota(JSON.stringify(lastSaved.furniture), JSON.stringify(snapshot.furniture));
      lastSaved = snapshot;
      markForSweep(...removed);
    },
    errorMessage: "Could not save the book's settings",
  });

  // The row moved on the server (another device). Our own save's echo compares equal and changes nothing.
  watch(
    () => doc().updated_at,
    () => {
      if (autosave.dirty.value || autosave.saving.value) return;
      const incoming = toSettingsDraft(doc());
      if (draftValueEqual(settingsRow(incoming), settingsRow(draft))) return;
      lastSaved = incoming;
      autosave.reset(incoming);
    },
  );

  function patch(values: Partial<BookSettingsDraft>) {
    Object.assign(draft, values);
  }

  return { draft, patch, ...autosave };
}
