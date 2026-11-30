<template>
  <section v-if="canWrite" class="rounded-lg border border-border bg-card overflow-hidden" aria-label="Extra features">
    <header class="px-4 py-2.5 border-b border-border">
      <h3 class="text-eyebrow text-muted-foreground">Extra features</h3>
      <p class="mt-1 text-caption text-muted-foreground">
        Something this character has that no class, species or background gives: a blessing, a bespoke armour rule.
      </p>
      <p v-if="!auth.isDM" class="mt-1 text-caption text-muted-foreground" data-testid="dm-asked-first">
        An official feature waits for your DM to allow it first.
      </p>
    </header>
    <ul v-if="given.length > 0" class="divide-y divide-border">
      <li v-for="g in given" :key="g.feature.id" class="px-4 py-2.5 flex items-center justify-between gap-3">
        <span class="text-body">{{ g.feature.name }}</span>
        <AppButton variant="outline" size="sm" :label="`Remove ${g.feature.name}`" :loading="pending" @click="apply(g.feature.id, 'remove')" />
      </li>
    </ul>
    <div class="px-4 py-3 flex flex-wrap items-center gap-2">
      <EntityCombobox v-model="picked" :options="options" placeholder="Add a feature…" />
      <AppButton variant="outline" size="sm" label="New feature" @click="startNew" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useApproveCharacterContent, useCharacterContentReviews } from "@/composables/party/useCharacterContentReviews";
import { useAuthStore } from "@/stores/auth";
import { useAllFeatures } from "@/composables/rules/useFeatures";
import { useToast } from "@/composables/useToast";
import { supabase } from "@/lib/supabase";
import { grantedFeatureIdsOf, type GrantedFeature } from "@/rules/features/characterFeatures";
import { expectNewFeature, takeNewFeature } from "@/components/features/featureHandoff";
import { withGrantedFeature, withoutGrantedFeature } from "@/components/features/extraFeatures";
import type { PartyMember } from "@/types/party.types";

/**
 * The features given to this one character (`class_choices.granted_features`, #911): picked from the official and homebrew
 * features of the character's edition, or made new and brought back to. Shown to whoever may edit the character (its owner or
 * the DM), and writes only that key, on a fresh copy of `class_choices`, as the optional-features card does.
 */
const { member, granted, canWrite } = defineProps<{
  member: PartyMember;
  granted: GrantedFeature[];
  canWrite: boolean;
}>();

const toast = useToast();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const { data: allFeatures } = useAllFeatures();
// Only the table's DM reads the flags (a player sees none but their own), and only the DM's add is an approval.
const reviews = useCharacterContentReviews(() => (auth.isDM ? member.id : null));
const { mutateAsync: approve } = useApproveCharacterContent();
const { mutateAsync: updateMember, isPending: pending } = useUpdatePartyMember();

const given = computed(() => granted.filter((g) => g.grant.kind === "granted"));
const givenIds = computed(() => new Set(grantedFeatureIdsOf(member.class_choices)));

/** Abilities of the character's edition, or of none (an edition-free homebrew one), that it does not have already. */
const options = computed(() =>
  (allFeatures.value ?? [])
    .filter((f) => f.kind === "feature" && (f.ruleset === undefined || f.ruleset === null || f.ruleset === member.ruleset) && !givenIds.value.has(f.id))
    .map((f) => ({ id: f.id, name: f.name })),
);

const picked = ref("");
watch(picked, (id) => {
  if (id === "") return;
  picked.value = "";
  void apply(id, "add");
});

/**
 * The DM giving a feature is the DM allowing it: the database flags an official feature that is not a feat for the DM to allow,
 * and the DM has just done so, so that one flag (this character, this feature) is approved and no other. If it fails the flag
 * stays in the queue and the DM is told.
 */
async function approveOwn(featureId: string) {
  try {
    const { data } = await reviews.refetch();
    const own = (data ?? []).find((r) => r.status === "pending" && r.reason === "granted" && r.party_member_id === member.id && r.ref === featureId);
    if (own) await approve({ reviewId: own.id, scope: "character" });
  } catch (e) {
    toast.error(toast.fromError(e, "The feature is on the character, but allowing it failed. It waits in the approval queue."));
  }
}

/** Reads `class_choices` fresh and changes only `granted_features` on that copy, so a pick made meanwhile is not overwritten. */
async function apply(featureId: string, change: "add" | "remove") {
  try {
    const { data, error } = await supabase.from("party_members").select("class_choices").eq("id", member.id).single();
    if (error) throw error;
    const current = data.class_choices;
    if (current === null || typeof current !== "object" || Array.isArray(current)) throw new Error("class_choices is not an object");
    const next = change === "add" ? withGrantedFeature({ ...current }, featureId) : withoutGrantedFeature({ ...current }, featureId);
    await updateMember({ id: member.id, update: { class_choices: next } });
    if (change === "add" && auth.isDM) await approveOwn(featureId);
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't change that feature."));
  }
}

// An ability the editor just made for this character (handed over in memory, once): give it to them. It is taken only once the sheet
// can write, so a sheet that cannot yet (its role still loading) keeps it for the moment it can, rather than losing it.
watch(
  () => canWrite,
  async (writable) => {
    if (!writable) return;
    const id = takeNewFeature(member.id);
    if (id !== null) await apply(id, "add");
  },
  { immediate: true },
);

/** The ability editor, which comes back here once the feature is made; it is then offered in the list. */
function startNew() {
  expectNewFeature(member.id, route.fullPath);
  void router.push({ path: "/features/new", query: { returnTo: route.fullPath, ruleset: member.ruleset } });
}
</script>
