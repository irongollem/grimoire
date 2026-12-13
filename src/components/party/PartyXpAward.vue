<template>
  <AppModal :open="open" size="sm" @close="emit('close')">
    <ModalHeader title="Award experience" tone="primary" />

    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-3">
      <div class="flex flex-wrap items-end gap-3">
        <label class="flex flex-col gap-1">
          <span class="text-eyebrow text-muted-foreground">XP</span>
          <AppInput v-model.number="amount" type="number" min="0" step="10" placeholder="0" tone="default" size="body" :block="false" class="w-28" />
        </label>
        <SegmentedControl v-model="how" :options="HOW_OPTIONS" size="sm" />
      </div>
      <p v-if="share > 0" class="text-caption text-muted-foreground" data-test="share">{{ share }} XP each to {{ chosen.length }} {{ chosen.length === 1 ? "hero" : "heroes" }}.</p>
      <PartyHeroChecklist v-model="picked" :heroes="rows" />
    </div>

    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5">
      <AppButton variant="subtle" size="sm" label="Cancel" @click="emit('close')" />
      <AppButton variant="primary" size="sm" :disabled="share <= 0 || saving" :label="saving ? 'Awarding…' : 'Award'" @click="award" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import { xpShare } from "@/rules/fight/fightXp";
import { isDeadHero } from "@/rules/heroHp";
import { levelForXp, type PartyMember } from "@/types/party.types";
import PartyHeroChecklist from "./PartyHeroChecklist.vue";

const { open, party, preset } = defineProps<{
  open: boolean;
  party: readonly PartyMember[];
  /** Ticked when the dialog opens. */
  preset: readonly string[];
}>();
const emit = defineEmits<{ close: [] }>();

const HOW_OPTIONS = [
  { value: "each" as const, label: "Each" },
  { value: "split" as const, label: "Split" },
];

const { mutateAsync: updateMember } = useUpdatePartyMember();
const toast = useToast();

const amount = ref<number | null>(null);
const how = ref<"each" | "split">("each");
const picked = ref<string[]>([]);
const saving = ref(false);

watch(
  () => open,
  (isOpen) => {
    if (isOpen) picked.value = preset.filter((id) => party.some((m) => m.id === id && !isDeadHero(m)));
  },
  { immediate: true },
);

const rows = computed(() => party.map((m) => ({ id: m.id, name: m.name, note: isDeadHero(m) ? "dead" : undefined })));
const chosen = computed(() => party.filter((m) => picked.value.includes(m.id) && !isDeadHero(m)));
/** What each ticked hero gets. */
const share = computed(() => {
  const total = Math.floor(amount.value || 0);
  if (total <= 0 || !chosen.value.length) return 0;
  return how.value === "split" ? xpShare(total, chosen.value.length) : total;
});

async function award() {
  const delta = share.value;
  const targets = chosen.value;
  if (delta <= 0) return;
  saving.value = true;
  const failed: PartyMember[] = [];
  let error: unknown;
  for (const m of targets) {
    const next = Math.max(0, (m.experience_points ?? 0) + delta);
    const leveled = levelForXp(next) > levelForXp(m.experience_points ?? 0);
    try {
      await updateMember({ id: m.id, update: { experience_points: next } });
      if (leveled) toast.info(`${m.name || "A hero"} has earned a level. Give it from Level up.`);
    } catch (e) {
      failed.push(m);
      error = e;
    }
  }
  saving.value = false;
  if (failed.length) {
    // Only the unpaid stay ticked, each owed exactly what this press was giving, so pressing Award again pays nobody twice.
    picked.value = failed.map((m) => m.id);
    how.value = "each";
    amount.value = delta;
    toast.error(`Could not award XP to ${failed.map((m) => m.name || "Unnamed").join(", ")}. ${toast.fromError(error, "")}`.trim());
    return;
  }
  toast.success(
    targets.length === 1 ? `Awarded ${delta} XP to ${targets[0].name || "the hero"}.` : `Awarded ${delta} XP to ${targets.length} heroes.`,
  );
  amount.value = null;
  emit("close");
}
</script>
