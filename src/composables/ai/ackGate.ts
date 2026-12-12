import { ref, type Ref } from "vue";

export interface AckGate {
  /** Whether the gate's dialog is up. The dialog's mount binds it and closes it itself. */
  open: Ref<boolean>;
  /** Opens the dialog, or joins the question already open, and resolves with the answer. */
  ask(): Promise<boolean>;
  confirm(): void;
  cancel(): void;
}

/**
 * One acknowledgement dialog asked before an AI action, shared by every caller (the likeness notice,
 * the AI-use notice, #1437 l5). Make one per kind at module level, so every mount and every caller
 * across the app holds the same question.
 *
 * Callers that ask while the dialog is already up wait on the same answer. The first version of this
 * (in `useLikenessGate`) kept one resolver, so a second action asked before the first was answered
 * replaced it, and the first action waited forever.
 */
export function createAckGate(): AckGate {
  const open = ref(false);
  let pending: Promise<boolean> | null = null;
  let settle: ((acknowledged: boolean) => void) | null = null;

  function ask(): Promise<boolean> {
    if (pending) return pending;
    pending = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    open.value = true;
    return pending;
  }

  function finish(acknowledged: boolean) {
    const resolve = settle;
    pending = null;
    settle = null;
    open.value = false;
    resolve?.(acknowledged);
  }

  return { open, ask, confirm: () => finish(true), cancel: () => finish(false) };
}
