import { createGlobalState, useStorage } from "@vueuse/core";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

/**
 * Whether the DM's rolls in the fight runner stay off the chat (epic #1437, decision 12). One ref for the whole app,
 * because the chip that flips it and the code that rolls are in different components. Kept on the device across turns
 * and fights: it is how this DM likes to run, not a fact about a fight. A roll captures the value when it is made
 * (`useRunnerRolls`), so flipping it later never changes the mark on a roll already shown.
 */
export const useRunnerRollVisibility = createGlobalState(() => {
  const hidden = useStorage<boolean>("grimoire:runner-rolls-hidden", false, safeLocalStorage());
  function toggle() {
    hidden.value = !hidden.value;
  }
  return { hidden, toggle };
});
