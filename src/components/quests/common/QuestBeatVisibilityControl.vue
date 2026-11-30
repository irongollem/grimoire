<template>
  <span class="inline-flex flex-col items-center gap-0.5">
    <QuestVisibilityTrack :size="size" :floor="floor" :model-value="beat.visibility" @update:model-value="pick" />
    <AppButton
      ref="whoButton"
      variant="link"
      size="inline-caption"
      :label="who"
      :aria-label="`Shown to: ${who}`"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="open = !open"
    />
    <QuestBeatRevealSecret v-if="secretToOffer !== null" :secret-id="secretToOffer" @done="secretToOffer = null" />
    <Teleport to="body">
      <div
        v-if="open"
        :ref="(el) => (floatingRef = el as HTMLElement | null)"
        data-slip
        role="dialog"
        aria-label="Who sees this beat"
        class="z-300 flex w-60 flex-col gap-2 rounded-md border border-border bg-popover p-3 text-foreground shadow-lg"
        :style="floatingStyle"
      >
        <AppCheckbox
          :model-value="beat.audience === 'party'"
          :disabled="beat.audience === 'party'"
          label="Whole party"
          @update:model-value="setAudience(wholePartyAudience())"
        />
        <div class="flex flex-col gap-1.5 border-t border-border pt-2">
          <AppCheckbox
            v-for="member in members"
            :key="member.id"
            :model-value="audienceIncludes(beat, member.id)"
            :disabled="beat.audience === 'members' && beat.audience_members.length === 1 && beat.audience_members[0] === member.id"
            :label="member.name"
            @update:model-value="setAudience(toggleAudienceMember(beat, member.id, members))"
          />
        </div>
        <p class="text-caption text-muted-foreground">Hidden beats keep this and use it once shown.</p>
      </div>
    </Teleport>
  </span>
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { useParty } from "@/composables/party/useParty";
import { useSetBeatAudience } from "@/composables/quests/useSetBeatAudience";
import { useSetBeatVisibility } from "@/composables/quests/useSetBeatVisibility";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { useToast } from "@/composables/useToast";
import { audienceIncludes, audienceLabel, wholePartyAudience } from "@/lib/reveal";
import { toggleAudienceMember } from "@/lib/quests/visibility";
import type { AudienceValue } from "@/types/audience.types";
import type { QuestBeat, QuestBeatVisibility } from "@/types/quest.types";
import QuestBeatRevealSecret from "./QuestBeatRevealSecret.vue";
import QuestVisibilityTrack from "./QuestVisibilityTrack.vue";

/**
 * What players know of one beat, set by hand (#1194): the three circles, wired
 * to the one visibility write, and beneath them who it is shown to (the whole
 * party, or only some members). A move sets visibility on the server; only a
 * step the DM picks comes through here, and never below `floor`.
 */
const { beat, floor = "hidden", size = "sm" } = defineProps<{
  beat: QuestBeat;
  /** The lowest the DM may set it (`visibilityFloor()`). */
  floor?: QuestBeatVisibility;
  size?: "sm" | "lg";
}>();

const toast = useToast();
const setBeatVisibility = useSetBeatVisibility();
const setBeatAudience = useSetBeatAudience();
const { data: party } = useParty();
const members = computed(() => (party.value ?? []).map((member) => ({ id: member.id, name: member.name })));
const who = computed(() => audienceLabel(beat.audience, beat.audience_members, members.value));

const open = ref(false);
const whoButton = ref<InstanceType<typeof AppButton> | null>(null);
const trigger = ref<Element | null>(null);
const { floatingRef, floatingStyle } = useAnchoredPopover(trigger, open, () => (open.value = false));
// AppButton is a component, so its root element is what the popover anchors to.
watchEffect(() => {
  const root: unknown = whoButton.value?.$el;
  trigger.value = root instanceof Element ? root : null;
});

// A beat tied to a canon secret offers to reveal the secret too, once the beat itself is revealed (#1255 item 21).
const secretToOffer = ref<string | null>(null);

async function pick(visibility: QuestBeatVisibility) {
  if (visibility === beat.visibility) return;
  try {
    await setBeatVisibility(beat, visibility);
    secretToOffer.value = visibility === "revealed" ? beat.canon_secret_id : null;
  } catch (caught) {
    toast.error(toast.fromError(caught));
  }
}

async function setAudience(next: AudienceValue) {
  const same = next.audience === beat.audience && next.audience_members.length === beat.audience_members.length && next.audience_members.every((id) => beat.audience_members.includes(id));
  if (same) return;
  try {
    await setBeatAudience(beat, next);
  } catch (caught) {
    toast.error(toast.fromError(caught));
  }
}
</script>
