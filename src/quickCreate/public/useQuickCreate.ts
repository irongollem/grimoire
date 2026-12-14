/**
 * Who asked for the quick-create sheet, and for what (#1437). Only state: the sheet itself is mounted by the DM
 * layout the first time this is opened, so the create mutations stay out of the boot.
 */
import { computed, shallowRef } from "vue";

export type QuickCreateType = "npc" | "quest" | "note" | "encounter" | "location";

export interface QuickCreateRequest {
  type: QuickCreateType;
  /** The page's own create for `type`, when the page lent one; otherwise the sheet's "Full form" goes to the type's route. */
  fullForm: (() => void) | null;
}

const request = shallowRef<QuickCreateRequest | null>(null);
let lastType: QuickCreateType = "npc";

/** `type` omitted (a "+" on a page with nothing of its own) reopens on the type last chosen. */
function open(type?: QuickCreateType, fullForm: (() => void) | null = null): void {
  const chosen = type ?? lastType;
  lastType = chosen;
  request.value = { type: chosen, fullForm: type ? fullForm : null };
}

function close(): void {
  request.value = null;
}

/** The type the sheet is switched to is the one a later bare "+" reopens on. */
function remember(type: QuickCreateType): void {
  lastType = type;
}

export function useQuickCreate() {
  return { request: computed(() => request.value), open, close, remember };
}
