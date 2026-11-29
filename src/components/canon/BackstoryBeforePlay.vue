<template>
  <section class="flex min-w-0 flex-col gap-1" aria-label="Before play" data-testid="before-play">
    <span class="text-eyebrow text-muted-foreground">Before play</span>
    <template v-if="editable">
      <RichTextEditor v-if="loaded" v-model="draft.text" size="sm" toolbar="focus" placeholder="Who they were before the campaign began…" />
      <AutosaveStatus :status="status" :error="saveError" />
    </template>
    <RichTextViewer v-else-if="opening" :content="opening" />
    <p v-else-if="!isError" class="m-0 text-caption italic text-muted-foreground">They have not written anything yet.</p>
    <!-- A failed read is said, never shown as an empty story: the editor stays away so nothing is saved over it. -->
    <div v-if="isError" class="flex flex-wrap items-center gap-2" data-testid="before-play-error">
      <p class="m-0 text-caption text-destructive">This could not be loaded.</p>
      <AppButton variant="ghost" size="sm" label="Try again" @click="refetch()" />
    </div>
    <p class="m-0 text-caption text-muted-foreground">Only this character's player and the DM read this. It opens the story and travels with the character.</p>
  </section>
</template>

<script setup lang="ts">
/**
 * "Before play" (#1226 story 10, frame 14): the first part of a backstory. It lives in `party_member_backstories`
 * (#1290), private to the character's owner, the player seated at it and the campaign's DM, so a character that leaves
 * this campaign takes it along. The public About (`party_members.player_description`) is a different field. The editor
 * appears, and autosave may write, only once the opening has loaded: a save before then would put an empty draft over
 * an opening that is merely not here yet.
 */
import { computed, reactive, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import { useBackstoryOpening, useSaveBackstoryOpening } from "@/composables/party/usePartyMemberBackstory";
import { useAutosave } from "@/composables/useAutosave";
import type { PartyMember } from "@/types/party.types";

const { member, editable } = defineProps<{ member: PartyMember; editable: boolean }>();

interface FieldDraft { text: string | null | undefined }
const { data: opening, isSuccess, isError, refetch } = useBackstoryOpening(() => member.id);
const loaded = computed(() => isSuccess.value);
const draft = reactive<FieldDraft>({ text: opening.value ?? null });
const { mutateAsync: saveOpening } = useSaveBackstoryOpening();
const { status, saveError, dirty, reset } = useAutosave<FieldDraft>({
  draft,
  initial: () => ({ text: opening.value ?? null }),
  equal: (a, b) => a.text === b.text,
  canSave: () => loaded.value,
  save: (snapshot) => saveOpening({ partyMemberId: member.id, opening: snapshot.text ?? null }),
});
watch(() => opening.value ?? null, (next) => {
  if (!dirty.value && next !== draft.text) reset({ text: next });
});
</script>
