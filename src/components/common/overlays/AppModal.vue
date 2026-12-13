<template>
  <Teleport to="body">
    <!--
      `:css="false"` — enter and leave are both driven from JS below, because
      the enter animation is not knowable at author time: a modal opened from a
      grid card flies out of that card's rect, and a modal opened from a deep
      link has no rect to fly from. One of those is a computed transform and the
      other is a plain fade, so there is no pair of CSS classes that covers both.
    -->
    <Transition :css="false" @enter="onEnter" @leave="onLeave" @after-leave="emit('afterLeave')">
      <div
        v-if="open"
        :class="cn('fixed inset-0 flex justify-center', ALIGN[align].container)"
        :style="[{ zIndex: zIndex ?? undefined, right: 'var(--dock-right, 0px)' }, align === 'sheet' ? keyboardPadding : undefined]"
        @mousedown.self="onBackdropClick"
      >
        <!--
          `pointer-events-none` so the mousedown lands on the container above,
          where `.self` can tell "clicked outside the panel" from "clicked the
          panel". With the backdrop swallowing the event instead, `.self` never
          matches and dismiss-on-backdrop quietly does nothing.
        -->
        <div data-modal-backdrop class="pointer-events-none absolute inset-0 bg-black/60 backdrop-blur-sm" />

        <!--
          `focus:outline-none`: the panel takes focus on open so a screen reader
          announces the dialog from its top, but it is `tabindex="-1"` and
          unreachable by Tab — so the ring marks something the user cannot have
          navigated to and reads as a stray highlight around the whole box.
          Every control inside keeps its own focus styling.

          `max-h-full` goes through `cn()` rather than sitting in the static
          class: tailwind-merge can only dedupe what it is handed, so a default
          left outside it is not a default at all — it simply wins, and a caller
          passing its own height in `panelClass` gets silently ignored.
        -->
        <div
          ref="panelRef"
          data-modal-panel
          class="relative flex flex-col overflow-hidden border border-border bg-card shadow-2xl focus:outline-none"
          :class="cn('w-full max-h-full', SIZES[size], ALIGN[align].panel, panelClass)"
          :role="role"
          aria-modal="true"
          :aria-labelledby="namedBy"
          :aria-describedby="describes"
          :aria-label="namedBy ? undefined : label"
          tabindex="-1"
          @keydown.tab="onTab"
        >
          <slot />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
/**
 * The modal shell: backdrop, blur, panel chrome, dismissal, focus containment
 * and the open animation. Everything inside the panel is the caller's.
 *
 * It exists because the recipe already existed five times over — `ConfirmDialog`,
 * `PaywallModal`, `BugReportModal`, `ArtPickerModal` and a shelf of feature
 * dialogs each hand-rolled the same `Teleport` → fixed inset → `bg-black/60
 * backdrop-blur-sm` → `rounded-xl border border-border bg-card shadow-2xl`
 * stack, and each stopped at a slightly different point. None of them trap
 * focus, most route Escape through their own listener rather than the hotkey
 * layer, and the backdrop-click handler was copied in a form where it cannot
 * fire (see the note on the backdrop above). A sixth copy was not worth
 * writing.
 */
import { computed, effectScope, ref, watch } from "vue";
import { useHotkeys } from "@/composables/useHotkeys";
import { useKeyboardSheet } from "@/composables/useKeyboardSheet";
import { cn } from "@/lib/utils";
import { takeModalOrigin } from "@/lib/modalOrigin";
import { canAnimate, originTransform, REST_TRANSFORM, whenSettled } from "@/lib/motion";
import { trapTab } from "./focusTrap";
import { provideModalAria } from "./modalAria";
import { isTopModal, useModalStack } from "./modalStack";

/**
 * Where the panel sits in the viewport.
 *
 * `center` for a dialog. `top` for a command palette, which belongs under the
 * reader's eye rather than in the middle of the screen. `sheet` rises from the
 * bottom edge on a phone and becomes an ordinary centred dialog from `sm` up —
 * the pattern the player-portal dialogs already used, and worth keeping,
 * because that portal is something people hold in one hand at the table.
 *
 * The corner radius belongs to this map rather than to the panel's static
 * class. It has to: a sheet squares off its bottom edge, and a `rounded-xl`
 * left in the static attribute is invisible to tailwind-merge — the same trap
 * `max-h-full` fell into. Naming the radius per alignment also means no rule
 * has to out-order another to win.
 */
const ALIGN = {
  center: { container: "items-center p-4", panel: "rounded-xl" },
  top: { container: "items-start p-4 pt-[12vh]", panel: "rounded-xl" },
  sheet: { container: "items-end p-0 sm:items-center sm:p-4", panel: "rounded-t-2xl rounded-b-none sm:rounded-xl" },
} as const;

const SIZES = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-3xl",
  xl: "max-w-5xl",
  // A sheet with a picture column beside two text columns (the monster sheet, #1193).
  "2xl": "max-w-6xl",
  full: "max-w-none",
} as const;

const {
  open,
  size = "md",
  align = "center",
  role = "dialog",
  panelClass,
  labelledBy,
  describedBy,
  label,
  originKey,
  dismissable = true,
  backdropDismiss = true,
} = defineProps<{
  open: boolean;
  /** Panel width. Height and anything else comes in through `panelClass`. */
  size?: keyof typeof SIZES;
  /** Vertical placement. `top` is for palettes; everything else wants `center`. */
  align?: keyof typeof ALIGN;
  /**
   * `alertdialog` for a modal that interrupts with something urgent — a
   * destructive confirmation, or a failure the reader has to acknowledge.
   * Screen readers treat it more insistently than a plain dialog, and it is
   * defined to carry a description, which `ModalHeader`'s subtitle supplies.
   *
   * Not the default: applied to an ordinary dialog it cries wolf, and a role
   * that always shouts stops being heard.
   */
  role?: "dialog" | "alertdialog";
  panelClass?: string;
  /**
   * Id of the element naming this dialog — usually the panel's own heading.
   *
   * Optional because a `ModalHeader` in the slot registers its heading's id
   * automatically (see `modalAria`). Pass it only to name the dialog after
   * something else, or when there is no `ModalHeader`.
   */
  labelledBy?: string;
  /** Id of the element describing this dialog. Also auto-registered by `ModalHeader`. */
  describedBy?: string;
  /** Fallback name, for a panel with no visible heading to point at. */
  label?: string;
  /**
   * Destination this modal was opened towards. When a click recorded an origin
   * rect for it (see `modalOrigin`), the panel grows out of that element
   * instead of fading in.
   */
  originKey?: string;
  /** Escape closes the modal, and by default so does a backdrop click. Default true. */
  dismissable?: boolean;
  /**
   * Narrows `dismissable` to the keyboard: Escape still closes, a click beside
   * the panel no longer does. (`dismissable` is the master switch — turning it
   * off closes both routes regardless of this.)
   *
   * For a dialog that wants an *answer* rather than a dismissal — a confirm, or
   * a roll the app is waiting on. A stray click beside the panel is not an
   * answer, but Escape still is: turning off `dismissable` instead would take
   * away the only keyboard way out, which for a keyboard user is a trap rather
   * than a safeguard.
   *
   * **Turn it off for any modal holding paid output** — a generation in flight,
   * or a finished one waiting to be accepted or discarded. The cost of a stray
   * click there is not a reopened dialog, it is credits: the Chronicler's recap
   * and the cartographer's styled map are both unrecoverable in-memory drafts
   * that a backdrop click used to throw away silently. Escape and the panel's
   * own controls still close it, and a modal holding a *finished* draft should
   * confirm on that route rather than just closing.
   *
   * A plain `boolean` rather than a nullable "inherit from `dismissable`",
   * because Vue casts an absent boolean prop to `false` rather than leaving it
   * undefined — so a `??` fallback here would read as "off" on every caller
   * that never mentions it.
   */
  backdropDismiss?: boolean;
}>();

const emit = defineEmits<{
  /** Escape, backdrop or a caller's own control asked for dismissal. */
  close: [];
  /**
   * The panel has finished animating out. A route-driven modal navigates here
   * rather than on `close`, so the exit is seen rather than cut off by the
   * unmount that a route change brings.
   */
  afterLeave: [];
}>();

const panelRef = ref<HTMLElement | null>(null);

/**
 * A sheet with a text box stays above a phone's on-screen keyboard. Padding, not position: the container and its
 * backdrop keep the whole screen, and only the panel is lifted into what can still be seen.
 */
const keyboard = useKeyboardSheet();
const keyboardPadding = computed(() => {
  if (!keyboard.open.value) return undefined;
  const { top, bottom } = keyboard.insets.value;
  return {
    paddingTop: `calc(${top}px + env(safe-area-inset-top) + 0.5rem)`,
    paddingBottom: `${bottom}px`,
  };
});

/**
 * A `ModalHeader` in the slot registers its heading and subtitle ids here, so a
 * dialog is named and described without the call site wiring anything. An
 * explicit prop still wins, for a modal named after something other than its
 * own header.
 */
/**
 * Painted above whatever it was opened over, by claim order rather than by the
 * order the modals appear in a template — see `modalStack`.
 */
const zIndex = useModalStack(() => open);

const registered = provideModalAria();
const namedBy = computed(() => labelledBy ?? registered.labelledBy.value ?? undefined);
const describes = computed(() => describedBy ?? registered.describedBy.value ?? undefined);

/**
 * Escape goes through the hotkey registry rather than a `document` listener, so
 * stacked overlays hand it back and forth in the order they opened — a picker
 * inside this modal closes itself first, and only a second Escape closes the
 * modal. `allowInTextEntry` because a dialog containing a search field still
 * has to close from inside that field.
 *
 * Two details here are load-bearing:
 *
 * - The registry resolves a same-layer collision by "most recently registered
 *   wins", and this shell is mounted long before it opens (the `v-if` sits
 *   inside the Teleport) — often beside the very dialog that will open it. So
 *   the binding is registered per *open* rather than per mount: the most
 *   recently opened modal is the one on top, and the one Escape should reach.
 *
 * - A non-dismissable modal still registers, and swallows the key. Escape on a
 *   modal stack means "dismiss the top thing"; when the top thing refuses, the
 *   answer is nothing — not the dialog beneath it closing sight unseen. This
 *   also keeps the page's own shortcuts suppressed while the modal is up,
 *   which is what the backdrop already does to the mouse.
 */
watch(
  () => open,
  (isOpen, _wasOpen, onCleanup) => {
    if (!isOpen) return;
    const scope = effectScope();
    scope.run(() => {
      useHotkeys(
        () => [
          {
            combo: "escape",
            description: "Close dialog",
            hidden: true,
            allowInTextEntry: true,
            handler: () => {
              // Escape pressed in the dock (a card opened from inside this sheet) is the dock's, not the sheet's.
              if (dismissable && !inDock(document.activeElement)) emit("close");
            },
          },
        ],
        { layer: "overlay" },
      );
    });
    onCleanup(() => scope.stop());
  },
  { immediate: true },
);

function onBackdropClick() {
  if (dismissable && backdropDismiss) emit("close");
}

// ── Focus ────────────────────────────────────────────────────────────────────

/** What had focus when the modal opened, so it can be handed back on close. */
let focusOnClose: HTMLElement | null = null;

/** The right-hand dock's root, or null while it is closed: a card opened from inside a sheet lives there. */
const DOCK = "[data-side-dock]";
function dockEl(): HTMLElement | null {
  return document.querySelector<HTMLElement>(DOCK);
}
function inDock(el: Element | null): boolean {
  return el !== null && el.closest(DOCK) !== null;
}

function onTab(event: KeyboardEvent) {
  trapTab(event, panelRef.value, dockEl());
}

/** Tab inside the dock leads back into this sheet at its ends, so the pair is one ring the keyboard can walk. */
function onDockTab(event: KeyboardEvent) {
  if (event.key !== "Tab" || !inDock(event.target as Element | null)) return;
  // Stacked modals each listen; only the one painted on top may take the key, or focus lands in a panel hidden beneath it.
  if (!isTopModal(zIndex.value)) return;
  trapTab(event, dockEl(), panelRef.value);
}
watch(
  () => open,
  (isOpen, _was, onCleanup) => {
    if (!isOpen) return;
    document.addEventListener("keydown", onDockTab);
    onCleanup(() => document.removeEventListener("keydown", onDockTab));
  },
  { immediate: true },
);

// ── Animation ────────────────────────────────────────────────────────────────

const ENTER_MS = 260;
const FADE_MS = 180;
const LEAVE_MS = 140;

function parts(root: Element) {
  return {
    backdrop: root.querySelector<HTMLElement>("[data-modal-backdrop]"),
    panel: root.querySelector<HTMLElement>("[data-modal-panel]"),
  };
}

function onEnter(el: Element, done: () => void) {
  focusOnClose = (document.activeElement as HTMLElement | null) ?? null;
  const { backdrop, panel } = parts(el);
  if (!backdrop || !panel || !canAnimate(el)) {
    if (panel) focusInside(panel);
    done();
    return;
  }

  // Consumed unconditionally, even when it turns out to be null: an origin left
  // unread would be collected by whichever modal opens next.
  const origin = originKey ? takeModalOrigin(originKey) : null;
  const to = panel.getBoundingClientRect();

  // Without an origin there is nowhere to fly from, so the panel swells very
  // slightly instead — the honest animation for "this did not come from
  // anywhere on screen".
  const from = origin ? originTransform(origin, to) : "scale(0.96)";

  whenSettled(
    [
      backdrop.animate({ opacity: [0, 1] }, { duration: FADE_MS, easing: "ease-out" }),
      panel.animate(
        { transform: [from, REST_TRANSFORM], opacity: [origin ? 0.4 : 0, 1] },
        {
          duration: origin ? ENTER_MS : FADE_MS,
          // Overshoot-free ease-out: the panel arrives rather than bounces.
          easing: origin ? "cubic-bezier(0.22, 1, 0.36, 1)" : "ease-out",
        },
      ),
    ],
    done,
  );

  focusInside(panel);
}

/**
 * The panel takes focus on open so a screen reader announces the dialog, unless
 * the dialog names a field to start in (`autofocus`): a dialog whose first job is
 * a search starts in it. Taking the panel regardless used to leave every
 * `autofocus` field inside a modal unfocused.
 */
function focusInside(panel: HTMLElement) {
  (panel.querySelector<HTMLElement>("[autofocus]") ?? panel).focus();
}

function onLeave(el: Element, done: () => void) {
  // Handed back before the panel goes, so focus is never left on a detached
  // element — which would drop it to <body> and lose the user's place.
  focusOnClose?.focus();
  focusOnClose = null;

  const { backdrop, panel } = parts(el);
  if (!backdrop || !panel || !canAnimate(el)) {
    done();
    return;
  }

  whenSettled(
    [
      backdrop.animate({ opacity: [1, 0] }, { duration: LEAVE_MS, easing: "ease-in" }),
      panel.animate(
        { transform: ["scale(1)", "scale(0.97)"], opacity: [1, 0] },
        { duration: LEAVE_MS, easing: "ease-in" },
      ),
    ],
    done,
  );
}
</script>
