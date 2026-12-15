<template>
  <div ref="triggerRef" class="flex w-fit flex-col gap-1">
    <AppButton
      :variant="variant"
      :size="size"
      :icon="IconHand"
      :icon-right="iconOnly ? undefined : IconChevronDown"
      :label="iconOnly ? undefined : 'Give to…'"
      :tooltip="tooltip"
      aria-label="Give to…"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :disabled="disabled || noCampaign"
      class="pointer-coarse:min-h-11"
      @click="open = !open"
    />
    <!-- Written out where there is room: a finger gets no tooltip. -->
    <p v-if="noCampaign && !iconOnly" class="text-caption text-muted-foreground">{{ NO_CAMPAIGN }}</p>
  </div>

  <!--
    Teleported and anchored (useAnchoredPopover), like EntitySendMenu: the rows that carry this menu sit in
    scroll panels and card grids that would clip an absolutely positioned panel. Every control is a button
    that is 44px under a finger, and nothing here waits for a hover (#1437 t7).
  -->
  <Teleport to="body">
    <div
      v-if="open"
      ref="floatingRef"
      :style="floatingStyle"
      data-slip
      tabindex="-1"
      class="z-300 max-h-[calc(100dvh-1rem)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-border bg-popover shadow-lg"
      role="dialog"
      aria-label="Give to…"
      @keydown.tab="trapTab($event, floatingRef)"
    >
      <div v-if="$slots.extra" class="flex flex-col gap-2 border-b border-border/50 px-3 py-2">
        <slot name="extra" />
      </div>

      <p class="px-3 pt-2 text-eyebrow text-muted-foreground">The party</p>
      <div class="flex flex-col py-1">
        <AppButton
          v-for="row in partyRows"
          :key="row.mode"
          variant="menu"
          size="md"
          block
          class="rounded-none pointer-coarse:min-h-11"
          :disabled="busy || blocked"
          @click="give({ mode: row.mode })"
        >
          <span class="flex flex-col items-start text-left">
            <span class="text-body">{{ row.title }}</span>
            <span v-if="row.hint" class="text-caption font-normal text-muted-foreground">{{ row.hint }}</span>
          </span>
        </AppButton>
      </div>

      <p class="border-t border-border/50 px-3 pt-2 text-eyebrow text-muted-foreground">One hero</p>
      <p v-if="!heroes.length" class="px-3 py-2 text-caption italic text-muted-foreground">No heroes yet.</p>
      <div v-else class="grid grid-cols-2 gap-1 px-2 py-2">
        <AppButton
          v-for="member in heroes"
          :key="member.id"
          variant="menu"
          size="body"
          class="pointer-coarse:min-h-11"
          :disabled="busy || blocked"
          :label="member.name"
          @click="give({ mode: 'hero', memberId: member.id }, member.name)"
        />
      </div>

      <div class="flex items-center justify-between gap-2 border-t border-border/50 px-3 py-2">
        <span class="text-caption text-muted-foreground">How many</span>
        <div class="flex items-center gap-1" role="group" aria-label="How many">
          <AppButton
            variant="subtle"
            size="sm"
            :icon="IconMinus"
            aria-label="One fewer"
            class="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            :disabled="quantity <= 1"
            @click="step(-1)"
          />
          <output class="min-w-8 text-center text-body font-semibold tabular-nums" aria-live="polite">{{ quantity }}</output>
          <AppButton
            variant="subtle"
            size="sm"
            :icon="IconAdd"
            aria-label="One more"
            class="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            :disabled="quantity >= maxQuantity"
            @click="step(1)"
          />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
/**
 * The DM's "Give to…" (#1437 t7, frame Loot): one menu for every way an item reaches the table. The party
 * (free to grab, Need or Greed when the table uses it, the stash) or one hero straight into their pack, and
 * how many. The `extra` slot sits at the top of the panel for what only some call sites have: the vault
 * passes its Quality select and base picker there.
 */
import { computed, effectScope, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { trapTab } from "@/components/common/overlays/focusTrap";
import type { ButtonVariants } from "@/components/common/controls/appButtonVariants";
import { useToast } from "@/composables/useToast";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { useHotkeys } from "@/composables/useHotkeys";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { useGiveLoot, type GiveItemDescriptor, type GiveTarget } from "@/composables/campaign/useGiveLoot";
import { useAppUiStore } from "@/stores/ui/app";
import { useCampaignStore } from "@/stores/campaign";
import { IconAdd, IconChevronDown, IconHand, IconMinus } from "@/lib/icons";

/** A conjured item has no pack row to run out of; this keeps a stray tap from handing out thousands. */
const CONJURED_CAP = 999;
const NO_CAMPAIGN = "Open a campaign to give this.";

const { item, disabled = false, variant = "primary", size = "md", iconOnly = false, blocked = false } = defineProps<{
  item: GiveItemDescriptor;
  disabled?: boolean;
  variant?: ButtonVariants["variant"];
  size?: ButtonVariants["size"];
  /** A compact trigger for a row: just the hand, with "Give to…" as its tooltip and name. */
  iconOnly?: boolean;
  /** The menu opens but nothing can be given yet: the `extra` slot still has a choice to make (#1359). */
  blocked?: boolean;
}>();

/** `given` carries how many left, so a list that holds the item can keep the rest. */
const emit = defineEmits<{ given: [count: number] }>();

const open = ref(false);
const busy = ref(false);
const quantity = ref(1);
const triggerRef = ref<HTMLElement | null>(null);
const { floatingRef, floatingStyle } = useAnchoredPopover(triggerRef, open, () => {
  open.value = false;
});

const appUi = useAppUiStore();
const campaign = useCampaignStore();
const noCampaign = computed(() => !campaign.activeCampaignId);
const tooltip = computed(() => (noCampaign.value ? NO_CAMPAIGN : iconOnly ? "Give to…" : ""));
// Read eagerly (one cached query, shared by every row): a panel that grew after it was placed would hang off the screen.
const { data: party } = useActiveParty();
const needOrGreedOn = useIsRuleEnabled("need_or_greed");
const { giveItem } = useGiveLoot();
const toast = useToast();

// A pack row cannot give more than it holds; a conjured item has no row to run out of.
// The hero who already carries the row is no place to give it to; the server refuses that.
const heroes = computed(() => (party.value ?? []).filter((m) => m.id !== item.source?.holderId));

const maxQuantity = computed(() => (item.source ? Math.max(1, item.quantity) : (item.cap ?? CONJURED_CAP)));

// Each opening starts from the item's own count, not from whatever the last opening left.
watch(open, (isOpen) => {
  if (isOpen) quantity.value = Math.min(Math.max(1, item.quantity), maxQuantity.value);
});

function focusTrigger() {
  triggerRef.value?.querySelector("button")?.focus();
}

// The panel is teleported to <body>, so a dialog it was opened from (the item sheet) neither keeps Tab in it
// nor knows Escape is meant for it: it takes focus itself, and an overlay Escape bound per opening, which the
// hotkey registry ranks above the dialog's.
watch(open, (isOpen, _wasOpen, onCleanup) => {
  if (!isOpen) return;
  const scope = effectScope();
  scope.run(() => {
    useHotkeys(
      [
        {
          combo: "escape",
          description: "Close Give to",
          allowInTextEntry: true,
          hidden: true,
          handler: () => {
            open.value = false;
            focusTrigger();
          },
        },
      ],
      { layer: "overlay" },
    );
  });
  onCleanup(() => scope.stop());
});

// Once it is placed: a panel still hidden for measuring cannot take focus.
watch(
  () => floatingStyle.value.visibility,
  (visibility) => {
    if (visibility === "visible" && open.value) floatingRef.value?.focus({ preventScroll: true });
  },
  { flush: "post" },
);

const partyRows = computed(() => {
  const rows: { mode: "free" | "roll" | "stash"; title: string; hint: string | null }[] = [
    { mode: "free", title: "Free to grab", hint: "First to tap takes one, on the Hearth or in chat" },
  ];
  if (needOrGreedOn.value) rows.push({ mode: "roll", title: "Roll Need or Greed", hint: "Everyone picks Need, Greed or Pass" });
  if (item.source?.holderId !== null) rows.push({ mode: "stash", title: "Party stash", hint: null });
  return rows;
});

// Clamped here as well as by the disabled buttons: two quick taps land before the button re-renders disabled.
function step(delta: number) {
  quantity.value = Math.min(maxQuantity.value, Math.max(1, quantity.value + delta));
}

async function give(target: GiveTarget, heroName?: string) {
  if (busy.value || blocked) return;
  busy.value = true;
  // Read once: the stepper stays live while the give is in flight.
  const count = quantity.value;
  try {
    const ok = await giveItem(item, target, count);
    // A refusal was already reported; the menu stays so the DM can try again.
    if (!ok) return;
    const hadFocus = floatingRef.value?.contains(document.activeElement);
    open.value = false;
    // Focus would otherwise fall out of the dialog underneath. Not for the row's icon, whose tooltip focus would raise.
    if (hadFocus && !iconOnly) focusTrigger();
    // A toast, not a line beside the trigger: handing out a pack row's last one removes the row and this menu with it.
    if (target.mode === "hero") toast.success(`Given to ${heroName}`);
    else if (target.mode === "stash") toast.success("Added to the party stash");
    else {
      toast.success("Dropped to the table");
      appUi.openChat();
    }
    emit("given", count);
  } finally {
    busy.value = false;
  }
}
</script>
