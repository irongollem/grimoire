<template>
  <div class="space-y-4 max-w-3xl">
    <!-- Where a DM decides who plays what also holds what is waiting on them (#943). -->
    <CharacterApprovalQueue />

    <!-- Loading -->
    <div
      v-if="membersQuery.isPending.value || partyQuery.isPending.value"
      class="text-center py-12"
    >
      <LoadingSpinner />
    </div>

    <template v-else>
      <!-- Member rows -->
      <div
        v-for="member in members"
        :key="member.id"
        class="rounded-lg border border-border bg-card p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-4"
      >
        <!-- Avatar + identity -->
        <div class="flex items-center gap-3 flex-1 min-w-0">
          <div class="relative shrink-0">
            <div
              class="h-9 w-9 rounded-full flex items-center justify-center text-heading-sm font-bold"
              :class="
                member.role === 'dm'
                  ? 'bg-gold-500/20 text-gold-400'
                  : 'bg-primary/20 text-primary'
              "
            >
              {{
                (member.display_name || member.user_id)
                  .slice(0, 2)
                  .toUpperCase()
              }}
            </div>
            <!-- Online indicator -->
            <span
              class="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card"
              :class="
                isOnline(member.user_id)
                  ? 'bg-elven-green'
                  : 'bg-muted-foreground/30'
              "
              :title="isOnline(member.user_id) ? 'Online' : 'Offline'"
            />
          </div>
          <div class="min-w-0">
            <p
              class="text-heading-xs font-semibold text-foreground truncate"
            >
              {{ member.display_name || "(unnamed player)" }}
            </p>
            <span
              class="inline-block text-eyebrow px-1.5 py-0.5 rounded"
              :class="
                member.role === 'dm'
                  ? 'bg-gold-500/15 text-gold-400'
                  : 'bg-primary/15 text-primary'
              "
            >
              {{ roleLabel(member) }}
            </span>
          </div>
        </div>

        <!-- Party member assignment (players only) -->
        <div
          v-if="member.role === 'player'"
          class="flex items-center gap-2 shrink-0"
        >
          <label
            class="text-caption text-muted-foreground italic whitespace-nowrap"
          >
            Character:
          </label>
          <EntityCombobox
            :key="`${member.id}-${comboboxKey}`"
            :model-value="member.party_member_id ?? ''"
            :options="characterOptions(member)"
            placeholder="Assign character…"
            class="min-w-40"
            @update:model-value="assignPartyMember(member, $event)"
          />
        </div>

        <!-- DM rows: a co-DM's character sits out while they run the game -->
        <div v-else class="shrink-0">
          <p v-if="sittingOutName(member)" class="text-caption text-muted-foreground italic">
            Character: {{ sittingOutName(member) }}, sitting out
          </p>
          <p v-else class="text-caption text-muted-foreground italic">
            Dungeon Master
          </p>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <AppButton
            v-if="handableCharacter(member)"
            variant="subtle"
            size="sm"
            label="Hand over…"
            :tooltip="`Hand ${handableCharacter(member)!.name} to someone for the session`"
            @click="handingOver = handableCharacter(member)"
          />
          <AppButton
            v-if="auth.isDM && handOversOfRow(member).length"
            variant="subtle"
            size="sm"
            label="Take back"
            :disabled="endHandOver.isPending.value"
            @click="takeBack(member)"
          />
          <AppButton
            v-if="isOwner && member.role === 'player'"
            variant="subtle"
            size="sm"
            label="Make co-DM"
            :disabled="setRole.isPending.value"
            @click="changeRole(member, 'dm')"
          />
          <AppButton
            v-if="isOwner && isCoDm(member)"
            variant="subtle"
            size="sm"
            label="Back to player"
            :disabled="setRole.isPending.value"
            @click="changeRole(member, 'player')"
          />
          <AppButton
            v-if="isOwnRow(member) && isCoDm(member)"
            variant="subtle"
            size="sm"
            label="Hand back the chair"
            :disabled="setRole.isPending.value"
            @click="handBackChair(member)"
          />
          <!-- The owner can't be removed; a co-DM is the owner's to remove. -->
          <AppButton
            v-if="member.role === 'player' || (isOwner && isCoDm(member))"
            variant="ghost"
            tone="danger"
            fill="tone"
            size="icon-xs"
            icon-size="md"
            :icon="IconRemoveUser"
            tooltip="Remove from campaign"
            :disabled="removeMember.isPending.value"
            @click="confirmRemove(member)"
          />
        </div>

        <!-- Who has whose character tonight (#1059), on its own line under the row:
             a caretaker keeps their own character, so this sits beside the picker,
             never in its place. -->
        <p v-if="handOverLine(member)" class="sm:basis-full text-caption italic text-muted-foreground">
          {{ handOverLine(member) }}
        </p>
      </div>

      <!-- Empty -->
      <div
        v-if="members.length <= 1"
        class="rounded-lg border border-dashed border-border p-8 text-center"
      >
        <IconParty class="h-8 w-8 text-muted-foreground/40 mx-auto mb-2" />
        <p class="text-body text-muted-foreground italic">
          No players have joined yet. Generate an invite link below to get started.
        </p>
      </div>

      <!-- Characters left behind by a removed player -->
      <div v-if="unattachedCharacters.length" class="space-y-2 pt-2">
        <h3 class="text-heading-sm font-semibold text-foreground">
          Characters without a player
        </h3>
        <p class="text-caption text-muted-foreground italic">
          These still show on the dashboard and party tracker but aren't attached
          to anyone. Assign one to a player above, or detach/remove it.
        </p>
        <div
          v-for="pm in unattachedCharacters"
          :key="pm.id"
          class="rounded-lg border border-border bg-card p-3 flex items-center gap-3"
        >
          <div class="min-w-0 flex-1">
            <p class="text-heading-xs font-semibold text-foreground truncate">
              {{ pm.name }}
            </p>
            <p class="text-caption text-muted-foreground italic truncate">
              {{ classLabels.labelOf(pm.id) || "Adventurer" }}{{ pm.level ? ` · Level ${pm.level}` : "" }}
            </p>
          </div>
          <!-- Claimed characters (owner_user_id set) can only be detached — RLS
               no longer permits deleting them; unclaimed ones can still be removed. -->
          <AppButton
            v-if="pm.owner_user_id"
            variant="ghost"
            size="icon-xs"
            icon-size="md"
            class="shrink-0 hover:bg-accent"
            :icon="IconUndo"
            tooltip="Detach: return to owner's pool"
            :disabled="detachCharacter.isPending.value"
            @click="detachOrphan(pm)"
          />
          <AppButton
            v-else
            variant="ghost"
            tone="danger"
            fill="tone"
            size="icon-xs"
            icon-size="md"
            class="shrink-0"
            :icon="IconDelete"
            :tooltip="onTheWall(pm) ? FALLEN_DELETE_REASON : 'Remove character'"
            :disabled="deleteCharacter.isPending.value || onTheWall(pm)"
            @click="removeOrphan(pm)"
          />
        </div>
      </div>
    </template>

    <HandOverDialog
      v-if="handingOver && campaignStore.activeCampaignId"
      :open="true"
      :member="handingOver"
      :campaign-id="campaignStore.activeCampaignId"
      @close="handingOver = null"
    />

    <!-- Confirm remove dialog -->
    <div
      v-if="memberToRemove"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
      @click.self="memberToRemove = null"
    >
      <div
        class="bg-card border border-border rounded-lg p-6 w-full max-w-sm space-y-4 shadow-gold-glow"
      >
        <h3 class="text-heading font-semibold text-foreground">
          {{ memberToRemove.role === "dm" ? "Remove co-DM?" : "Remove Player?" }}
        </h3>
        <p class="text-body text-muted-foreground italic">
          Remove
          <strong class="text-foreground">{{
            memberToRemove.display_name || "this player"
          }}</strong>
          from the campaign? They can rejoin via a new invite link.
        </p>
        <p v-if="memberToRemove.role === 'dm'" class="text-body text-muted-foreground italic">
          What they wrote stays in the campaign and passes to you.
        </p>
        <p v-if="removedPlayerCharacters.length" class="text-body text-muted-foreground italic">
          Character<span v-if="removedPlayerCharacters.length > 1">s</span>
          <strong class="text-foreground">{{ removedCharacterNames }}</strong>
          <template v-if="removedPlayerCharacters.length > 1"> return</template><template v-else> returns</template>
          to the player's own pool automatically; nothing is deleted, and they can
          bring {{ removedPlayerCharacters.length > 1 ? "them" : "it" }} to another campaign.
        </p>
        <div class="flex gap-2 justify-end">
          <AppButton
            variant="subtle"
            size="body"
            label="Cancel"
            @click="memberToRemove = null"
          />
          <AppButton
            variant="tinted"
            tone="danger"
            emphasis="solid"
            size="body"
            label="Remove"
            :disabled="removeMember.isPending.value"
            @click="doRemove"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { IconParty, IconRemoveUser, IconDelete, IconUndo } from '@/lib/icons';
import {
  useCampaignMembers,
  useUpdateCampaignMember,
  useRemoveCampaignMember,
  useSetMemberRole,
} from "@/composables/campaign/useCampaignMembers";
import { useParty, useDeletePartyMember } from "@/composables/party/useParty";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { useCharacterCaretakers, useEndHandOver } from "@/composables/party/useCharacterCaretakers";
import { FALLEN_DELETE_REASON, hasMemorialInEffect, useCampaignMemorials } from "@/composables/memorials/useMemorials";
import { useDetachCharacter } from "@/composables/party/useCharacterPool";
import { useCampaignPresence } from "@/composables/campaign/useCampaignPresence";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import HandOverDialog from "@/components/party/HandOverDialog.vue";
import CharacterApprovalQueue from "@/components/campaign/CharacterApprovalQueue.vue";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import type { CampaignMember, CampaignRole } from "@/types/campaign.types";
import type { PartyMember } from "@/types/party.types";
import type { CharacterCaretaker } from "@/types/caretaker.types";


const membersQuery = useCampaignMembers();
const { isOnline } = useCampaignPresence();
const partyQuery = useParty();
const updateMember = useUpdateCampaignMember();
const removeMember = useRemoveCampaignMember();
const setRole = useSetMemberRole();
const campaignStore = useCampaignStore();
const auth = useAuthStore();
const deleteCharacter = useDeletePartyMember();
const { data: memorials } = useCampaignMemorials();
const onTheWall = (pm: PartyMember) => hasMemorialInEffect(memorials.value, pm.id);
const detachCharacter = useDetachCharacter();
const { confirm } = useConfirm();
const toast = useToast();
// Bumped when a cancelled hand-over must put every seat dropdown back on its stored value.
const comboboxKey = ref(0);

const isOwner = computed(() => campaignStore.isOwner);
const ownerId = computed(() => campaignStore.activeCampaign?.user_id);

const isOwnerRow = (m: CampaignMember) => m.user_id === ownerId.value;
const isCoDm = (m: CampaignMember) => m.role === "dm" && !isOwnerRow(m);
const isOwnRow = (m: CampaignMember) => m.user_id === auth.user?.id;

function roleLabel(m: CampaignMember): string {
  if (isOwnerRow(m)) return "Owner";
  return m.role === "dm" ? "Co-DM" : "Player";
}

// Hand-overs in force (#1059): a caretaker's row says who they look after, the
// owner's row says who has the character, and the DM may end either.
const caretakers = useCharacterCaretakers(() => campaignStore.activeCampaignId);
const endHandOver = useEndHandOver();

// Until the hand-overs have loaded a row says nothing about them, and offers no
// "Hand over…" that might be wrong.
function minding(m: CampaignMember): CharacterCaretaker[] {
  const active = caretakers.active.value;
  if (!active) return [];
  return active.filter((h) => h.caretaker_user_id === m.user_id);
}

function withCaretaker(m: CampaignMember): CharacterCaretaker | null {
  const active = caretakers.active.value;
  if (!active || !m.party_member_id) return null;
  return (
    active.find(
      (h) => h.party_member_id === m.party_member_id && h.caretaker_user_id !== m.user_id,
    ) ?? null
  );
}

function handOversOfRow(m: CampaignMember): CharacterCaretaker[] {
  const owned = withCaretaker(m);
  return owned ? [owned] : minding(m);
}

// The DM may hand a player's own character to someone else (#1059), while it is not already handed over.
const handingOver = ref<PartyMember | null>(null);
function handableCharacter(m: CampaignMember): PartyMember | null {
  if (!auth.isDM || m.role !== "player" || !m.party_member_id || !caretakers.active.value) return null;
  if (withCaretaker(m)) return null;
  const character = partyMembers.value.find((pm) => pm.id === m.party_member_id);
  return character && character.owner_user_id === m.user_id ? character : null;
}

const characterNameOf = (partyMemberId: string): string =>
  partyMembers.value.find((pm) => pm.id === partyMemberId)?.name ?? "a character";
const userNameOf = (userId: string): string =>
  members.value.find((m) => m.user_id === userId)?.display_name || "another player";

/** "Brakka is with Tomas." and/or "Looking after Mira." for a row; null when neither. */
function handOverLine(m: CampaignMember): string | null {
  const parts: string[] = [];
  const handedOut = withCaretaker(m);
  if (handedOut) {
    parts.push(`${characterNameOf(handedOut.party_member_id)} is with ${userNameOf(handedOut.caretaker_user_id)}.`);
  }
  const minded = minding(m);
  if (minded.length) {
    parts.push(`Looking after ${minded.map((h) => characterNameOf(h.party_member_id)).join(" and ")}.`);
  }
  return parts.length ? parts.join(" ") : null;
}

function takeBack(m: CampaignMember) {
  for (const handOver of handOversOfRow(m)) {
    endHandOver.mutate(handOver, { onError: (error) => toast.error(toast.fromError(error)) });
  }
}

function sittingOutName(m: CampaignMember): string | null {
  if (!isCoDm(m) || !m.party_member_id) return null;
  return partyMembers.value.find((pm) => pm.id === m.party_member_id)?.name ?? null;
}

// The server refuses a change the caller may not make; show why.
function changeRole(member: CampaignMember, role: CampaignRole) {
  setRole.mutate(
    { id: member.id, role },
    { onError: (error) => toast.error(toast.fromError(error)) },
  );
}

async function handBackChair(member: CampaignMember) {
  const ok = await confirm(
    "You become a player again. What you wrote stays in the campaign and passes to the owner.",
    { title: "Hand back the chair?", confirmLabel: "Hand back", danger: false },
  );
  if (ok) changeRole(member, "player");
}

const members = computed(() => membersQuery.data.value ?? []);
const partyMembers = computed(() => partyQuery.data.value ?? []);
const classLabels = useMemberClassLabels(() => partyMembers.value);

// Characters that render on the dashboard/party tracker but aren't attached to
// any player — a player was removed (or a link cleared) and the character was
// left behind. Excludes DM-managed offered characters (an intentional pool) and
// bench characters owned by a player who is still a member.
const unattachedCharacters = computed<PartyMember[]>(() => {
  const memberUserIds = new Set(members.value.map((m) => m.user_id));
  const linkedIds = new Set(
    members.value.map((m) => m.party_member_id).filter((id): id is string => !!id),
  );
  return partyMembers.value.filter(
    (pm) =>
      !pm.is_dm_managed &&
      !linkedIds.has(pm.id) &&
      (pm.owner_user_id === null || !memberUserIds.has(pm.owner_user_id)),
  );
});

async function removeOrphan(pm: PartyMember) {
  const ok = await confirm(`Delete "${pm.name}" from the party? This can't be undone.`, {
    title: "Remove character?",
    confirmLabel: "Remove",
  });
  if (!ok) return;
  await deleteCharacter.mutateAsync(pm);
}

// Claimed characters (owner_user_id set) can no longer be deleted here — RLS
// only allows the owner to destroy their own character. Detach is the durable
// replacement: it returns to the owner's pool with progress intact.
async function detachOrphan(pm: PartyMember) {
  const ok = await confirm(`Return "${pm.name}" to its owner's pool? It leaves this campaign, but nothing is deleted.`, {
    title: "Detach character?",
    confirmLabel: "Detach",
    danger: false,
  });
  if (!ok) return;
  try {
    await detachCharacter.mutateAsync(pm.id);
  } catch (error) {
    toast.error(toast.fromError(error));
  }
}

// Only show party members not already assigned to another player
function availablePartyMembers(forMember: CampaignMember) {
  const takenIds = new Set(
    members.value
      .filter((m) => m.id !== forMember.id && m.party_member_id)
      .map((m) => m.party_member_id!),
  );
  return partyMembers.value.filter((pm) => !takenIds.has(pm.id));
}

// EntityCombobox options: composed "Name · Class Level" label, searchable by name.
function characterOptions(forMember: CampaignMember): { id: string; name: string }[] {
  return availablePartyMembers(forMember).map((pm) => {
    const label = classLabels.labelOf(pm.id);
    // A multiclass label ("Fighter 4 / Wizard 3") already carries the levels.
    const level = !label.includes(" / ") && pm.level ? ` ${pm.level}` : "";
    return { id: pm.id, name: `${pm.name}${label ? ` · ${label}` : ""}${level}` };
  });
}

async function assignPartyMember(member: CampaignMember, partyMemberId: string) {
  const character = partyMembers.value.find((pm) => pm.id === partyMemberId);
  // Linking a character nobody owns hands it to the player (the database makes
  // them its owner). Clearing a seat, or re-linking one they own, hands over nothing.
  if (character && character.owner_user_id === null) {
    const player = member.display_name || "this player";
    const ok = await confirm(
      "It becomes their character. They keep it if they leave the campaign, and only they can delete it.",
      { title: `Give ${character.name} to ${player}?`, confirmLabel: "Give character", danger: false },
    );
    if (!ok) {
      // The combobox shows the new pick already; remount it on the seat's real value.
      comboboxKey.value += 1;
      return;
    }
  }
  updateMember.mutate(
    { id: member.id, update: { party_member_id: partyMemberId || null } },
    { onError: (error) => toast.error(toast.fromError(error)) },
  );
}

const memberToRemove = ref<CampaignMember | null>(null);

// Match detach_characters_on_membership_delete exactly: only characters owned
// by the removed user detach. A linked DM-managed character stays in the
// campaign and must not be promised as returning to the player's pool.
const removedPlayerCharacters = computed<PartyMember[]>(() => {
  const member = memberToRemove.value;
  if (!member) return [];
  return partyMembers.value.filter((pm) => pm.owner_user_id === member.user_id);
});
const removedCharacterNames = computed(() =>
  removedPlayerCharacters.value.map((pm) => pm.name).join(", "),
);

function confirmRemove(member: CampaignMember) {
  memberToRemove.value = member;
}

// Detach-never-delete (#730): the server-side removal trigger returns the
// player's characters to their own pool. No client-side deletion needed.
async function doRemove() {
  const member = memberToRemove.value;
  if (!member) return;
  removeMember.mutate(member.id, {
    onSuccess: () => {
      memberToRemove.value = null;
    },
  });
}
</script>
