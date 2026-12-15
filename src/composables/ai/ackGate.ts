import { ref, type Ref } from "vue";

export interface AckGate {
  /** Whether the gate's dialog is up. The dialog's mount binds it and closes it itself. */
  open: Ref<boolean>;
  /** Opens the dialog and resolves with the answer; resolves `false` at once while it is already up. */
  ask(): Promise<boolean>;
  confirm(): void;
  cancel(): void;
}

/**
 * One acknowledgement dialog asked before an AI action, shared by every caller (the likeness notice,
 * the AI-use notice, #1437 l5). Make one per kind at module level, so every mount and every caller
 * across the app holds the same question.
 *
 * The dialog answers for the one action that opened it. An action asked while it is already up is
 * declined at once: one Continue must not set off a second request the DM never saw, and waiting on
 * the same answer would do exactly that. The first version of this (in `useLikenessGate`) kept one
 * resolver, so a second action replaced the first, which then waited forever; declining settles both.
 */
export function createAckGate(): AckGate {
  const open = ref(false);
  let settle: ((acknowledged: boolean) => void) | null = null;

  function ask(): Promise<boolean> {
    if (settle) return Promise.resolve(false);
    const answer = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    open.value = true;
    return answer;
  }

  function finish(acknowledged: boolean) {
    const resolve = settle;
    settle = null;
    open.value = false;
    resolve?.(acknowledged);
  }

  return { open, ask, confirm: () => finish(true), cancel: () => finish(false) };
}
