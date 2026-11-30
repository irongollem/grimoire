<template>
  <AppModal :open="open" size="lg" align="sheet" @close="emit('close')">
    <ModalHeader
      title="Add a connection"
      :subtitle="`Connect ${subjectName} to…`"
      :icon="IconNetwork"
      tone="primary"
      closeable
      @close="emit('close')"
    />

    <div class="grid min-h-0 flex-1 gap-5 overflow-y-auto overscroll-contain px-5 py-4 md:grid-cols-2">
      <div class="min-w-0">
        <span class="field-label">Who or what</span>
        <WorldEntityPicker :subject="subject" @pick="onPick" />
      </div>

      <div class="min-w-0" data-testid="add-connection-right">
        <p v-if="!other" class="py-6 text-center text-caption italic text-muted-foreground">
          Pick who or what {{ subjectName }} is tied to, then say how.
        </p>

        <div v-else class="flex flex-col gap-3">
          <div>
            <template v-if="isFactionMembershipPair">
              <span class="field-label">{{ subject.kind === 'faction' ? 'Choose their role' : `Choose ${subjectName}’s role in ${other.name}` }}</span>
              <div class="flex flex-wrap gap-1.5" role="group" aria-label="Faction role">
                <AppButton v-for="r in roleList" :key="r" variant="chip" size="md" :active="choice?.home === 'membership' && role === r" :label="r" @click="chooseRole(r)" />
              </div>
              <p v-if="headed" class="text-caption italic text-muted-foreground">This faction already has a head, so Leader and Head of house are not offered.</p>
            </template>
            <template v-else>
              <span class="field-label">How is {{ subjectName }} tied to {{ other.name }}?</span>
              <TypeChoiceChips :key="other.id" :choices="choices" :current="choice" label="Type" @pick="choice = $event" />
            </template>
            <p v-if="choices.length === 0" class="text-caption italic text-muted-foreground">
              Nothing ties a {{ kindNoun(subject.kind).toLowerCase() }} to a {{ kindNoun(other.kind).toLowerCase() }} yet.
            </p>
            <p v-if="alreadyWords.length > 0" class="mt-1 text-caption italic text-muted-foreground" data-testid="already">
              Already: {{ alreadyWords.join(", ") }}. A second type is a second link.
            </p>
            <AddConnectionKinNote
              v-if="isPersonPair"
              :subject="subject"
              :other="other"
              :subject-name="subjectName"
              :other-name="other.name"
            />
          </div>

          <template v-if="choice">
            <p class="text-body text-foreground" data-testid="sentence">
              {{ subjectName }} {{ choice.word }} {{ other.name }}
              <span class="block text-caption italic text-muted-foreground">
                and on {{ other.name }}’s sheet: {{ opposite }} {{ subjectName }}
              </span>
            </p>

            <!-- A record has fields of its own; a link has a note, a told line and who knows. -->
            <template v-if="choice.home === 'membership'">
              <p class="text-caption italic text-muted-foreground">Role: {{ role }}</p>
            </template>
            <p v-else-if="replacesLine" class="text-caption italic text-muted-foreground" data-testid="replaces">{{ replacesLine }}</p>

            <template v-if="!choice.home">
              <div>
                <label class="field-label" :for="noteId">Note <span class="font-normal normal-case italic text-muted-foreground">yours</span></label>
                <AppInput :id="noteId" v-model="note" tone="card" size="body" block placeholder="Why they are tied" />
              </div>
              <div>
                <label class="field-label" :for="toldId">Told <span class="font-normal normal-case italic text-muted-foreground">what someone who knows reads</span></label>
                <AppInput :id="toldId" v-model="told" tone="card" size="body" block placeholder="What the party would say" />
              </div>
              <div>
                <span class="field-label">Who knows</span>
                <AudienceValueRevealControl
                  :audience="whoKnows.audience"
                  :audience-members="whoKnows.audience_members"
                  :name="`${subjectName} and ${other.name}`"
                  @change="(next) => (whoKnows = next)"
                />
                <p class="mt-1 text-caption italic text-muted-foreground">Nobody, to begin with.</p>
              </div>
            </template>
            <p v-else-if="choice.home === 'kin'" class="text-caption italic text-muted-foreground">
              Kin keeps its own dialog, with birth-year checks, under Family.
            </p>
          </template>
        </div>
      </div>
    </div>

    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5 pt-2">
      <AppButton variant="subtle" size="sm" label="Cancel" @click="emit('close')" />
      <AppButton
        variant="primary"
        size="sm"
        :label="choice?.home === 'kin' ? 'Add in Family' : 'Add connection'"
        :loading="create.isPending.value"
        :disabled="!canAdd"
        @click="add"
      />
    </div>
  </AppModal>

  <!-- Kin has its own dialog (birth-year checks, parentage); it is read only when asked for. -->
  <AddRelativeDialog
    v-if="relativeOpen && subjectPerson"
    :subject="subjectPerson"
    open
    :initial-relation="relation"
    @close="relativeOpen = false"
    @added="relativeOpen = false"
  />
</template>

<script setup lang="ts">
/**
 * Add a connection (#1084, board 04). The left side is the global search
 * engine, limited to what can hold a tie; once something is picked, the right
 * side offers the types the two kinds can hold, the sentence read both ways,
 * and either a link's note, told line and who knows, or a record's own fields
 * (a membership's role, what a one-valued record replaces). Kin is not
 * duplicated here: it opens the Add relative dialog at the right relation.
 *
 * The dialog closes on Add with no navigation: the new row appearing in the
 * block it was added from is the confirmation.
 */
import { computed, ref, useId, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import WorldEntityPicker from "@/components/common/entity/WorldEntityPicker.vue";
import AudienceValueRevealControl from "@/components/common/reveal/AudienceValueRevealControl.vue";
import TypeChoiceChips from "@/components/connections/TypeChoiceChips.vue";
import AddConnectionKinNote from "@/components/connections/AddConnectionKinNote.vue";
import AddRelativeDialog from "@/components/kinship/AddRelativeDialog.vue";
import {
  HOME_LABEL,
  kinRelationFor,
  offeredRoles,
  oppositeWord,
} from "@/components/connections/connectionRows";
import { useCreateConnection, type NamedRef } from "@/composables/connections/useConnections";
import { useFactionHeaded } from "@/composables/factions/useFactions";
import { useToast } from "@/composables/useToast";
import { kindNoun } from "@/lib/worldWeb/kinds";
import { nobodyAudience } from "@/lib/reveal";
import { IconNetwork } from "@/lib/icons";
import { personKey } from "@/lib/kinship/keys";
import { connectionWord, typeChoices, type TypeChoice } from "@/lib/worldLinks/connections";
import type { AudienceValue } from "@/types/audience.types";
import type { Connection, WorldRef } from "@/types/connections.types";
import type { KinRelation } from "@/types/kinship.types";

const { open, subject, subjectName, connections } = defineProps<{
  open: boolean;
  subject: WorldRef;
  subjectName: string;
  /** The block's rows, to say what is already tied and what a one-valued record replaces. */
  connections: readonly Connection[];
}>();
const emit = defineEmits<{ close: [] }>();


const toast = useToast();
const create = useCreateConnection();
const noteId = useId();
const toldId = useId();

const other = ref<NamedRef | null>(null);
const choice = ref<TypeChoice | null>(null);
const note = ref("");
const told = ref("");
const whoKnows = ref<AudienceValue>(nobodyAudience());
const role = ref("Member");
const relativeOpen = ref(false);
const relation = ref<KinRelation>("relative");

function reset() {
  other.value = null;
  choice.value = null;
  note.value = "";
  told.value = "";
  whoKnows.value = nobodyAudience();
  role.value = "Member";
}
watch(() => open, (now) => { if (now) reset(); });

function onPick(picked: NamedRef) {
  other.value = picked;
  choice.value = null;
}

const choices = computed(() => (other.value ? typeChoices(subject.kind, other.value.kind) : []));

const isPersonPair = computed(
  () => (subject.kind === "npc" || subject.kind === "party_member") && (other.value?.kind === "npc" || other.value?.kind === "party_member"),
);
const subjectPerson = computed(() => (subject.kind === "npc" || subject.kind === "party_member" ? personKey(subject.kind === "npc" ? "npc" : "pc", subject.id) : null));

/** Ties this pair already has in the block: a second type is a second link. */
const alreadyWords = computed(() => {
  const o = other.value;
  if (!o) return [];
  return connections.filter((c) => c.other_kind === o.kind && c.other_id === o.id).map((c) => connectionWord(c, subject.kind));
});

const opposite = computed(() => (other.value && choice.value ? oppositeWord(subject.kind, other.value.kind, choice.value) : ""));

// ── A membership's role ────────────────────────────────────────────────────────
const factionId = computed(() => {
  if (!other.value) return null;
  if (subject.kind === "faction") return subject.id;
  if (other.value.kind === "faction") return other.value.id;
  return null;
});
const headed = useFactionHeaded(factionId);
const roleList = computed(() => offeredRoles(headed.value));
const isFactionMembershipPair = computed(() => choices.value.some((c) => c.home === "membership"));
function chooseRole(next: string) {
  role.value = next;
  choice.value = choices.value.find((c) => c.home === "membership") ?? null;
}
watch(roleList, (list) => { if (!list.includes(role.value)) role.value = "Member"; });

/** "Moves Brenna's home from Thane's Crossing to Drover's Rest": a one-valued record replaces its old value. */
const replacesLine = computed(() => {
  const c = choice.value;
  const o = other.value;
  if (!c?.single || !c.subjectIsFrom || !c.home || !o) return null;
  const existing = connections.find((x) => x.source === c.home && x.other_id !== o.id);
  if (!existing || c.home === "kin" || c.home === "quest") return null;
  return `Moves ${subjectName}’s ${HOME_LABEL[c.home]} from ${existing.other_name} to ${o.name}.`;
});

const canAdd = computed(() => other.value !== null && choice.value !== null && !create.isPending.value);

async function add() {
  const o = other.value;
  const c = choice.value;
  if (!o || !c) return;
  if (c.home === "kin") {
    relation.value = kinRelationFor(c);
    relativeOpen.value = true;
    emit("close");
    return;
  }
  try {
    await create.mutateAsync({
      subject,
      other: o,
      choice: c,
      ...(c.home === "membership" ? { role: role.value } : {}),
      ...(!c.home && note.value.trim() !== "" ? { note: note.value.trim() } : {}),
      ...(!c.home && told.value.trim() !== "" ? { told: told.value.trim() } : {}),
      ...(!c.home && whoKnows.value.audience !== "nobody" ? { audience: whoKnows.value } : {}),
    });
    emit("close");
  } catch (e) {
    toast.error(toast.fromError(e, "Could not add the connection. Please try again."));
  }
}
</script>

<style scoped>
@reference "@/assets/main.css";
.field-label {
  @apply mb-1 block text-label-lg font-semibold text-muted-foreground;
}
</style>
