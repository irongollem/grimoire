/**
 * Whether a pointer landed in a modal (or a picker opened from one) that is only inside a menu in the DOM, never on
 * screen. A modal teleports to `body`, so a click on its backdrop is outside the menu that opened it, and must not close
 * it. `fixed inset-0` alone is not the test: a menu's own click-away backdrop has the same classes (the campaign
 * switcher's) and has to count as a click away.
 */
export function isInsideModal(target: Element): boolean {
  if (target.closest('[aria-modal="true"], [data-nested-popover]')) return true;
  // AppModal's container is the backdrop's click target; the dialog is its child.
  return target.closest(".fixed.inset-0")?.querySelector('[aria-modal="true"]') != null;
}
