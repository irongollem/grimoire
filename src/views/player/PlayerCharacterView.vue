<template>
  <!-- Most players hold a tablet: every button on the sheet is 44px under a finger (#1437 y3). -->
  <div class="@container space-y-4 pb-8 pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_input[inputmode]]:min-h-11 pointer-coarse:[&_input[type=number]]:min-h-11">
    <!-- Hit points follow the player down the page once the header's own row is gone. -->
    <PlayerHpStrip
      v-if="member"
      :member="member"
      :wildshape="activeWildshape ?? undefined"
      v-model:height="hpStripHeight"
      :visible="hpRowOutOfSight"
    />
    <!-- The party is still loading: a character is named but not read yet. Never "No character linked" for that beat. -->
    <ListSkeleton v-if="!member && memberLoading" variant="stack" :count="3" />
    <!-- No character linked -->
    <div v-else-if="!member" class="text-center py-16 space-y-4">
      <p class="text-heading text-muted-foreground">No character linked</p>
      <p class="text-body text-muted-foreground italic">
        Build your own character sheet, or ask your DM to link you to an existing party member.
      </p>
      <AppButton to="/play/character/create" variant="primary" size="md" label="Create Character" />
    </div>

    <!-- With room for both (a landscape tablet) a player's sheet puts the card in a left column with the tabs beside
         it (#1437). The room is the sheet's own width, not the window's: beside the player's sidebar and the fight
         panel a laptop leaves the sheet about 40rem, and two columns there clipped the right one. The DOM keeps the
         phone's reading order, and the DM's party page stays one column. -->
    <div
      v-else
      class="space-y-4 @4xl:data-columns:grid @4xl:data-columns:grid-cols-[22rem_minmax(0,1fr)] @4xl:data-columns:items-start @4xl:data-columns:gap-4 @4xl:data-columns:space-y-0"
      :data-columns="props.memberId ? undefined : ''"
    >
      <div class="min-w-0 space-y-4" data-testid="sheet-side">
        <!-- Status banner: shown only for a character seated at the active table; silent when the editions match. -->
        <CharacterEditionNotice
          v-if="campaign.activeCampaign && member.campaign_id === campaign.activeCampaign.id"
          :member="member"
          :campaign="campaign.activeCampaign"
        />
        <CharacterApprovalNotice v-if="member.campaign_id" :member="member" />
        <CharacterCaretakingNotice :member="member" :viewed-by-dm="!!memberId" />
        <MemorialBanner v-if="memorialInEffect" :memorial="memorialInEffect" :viewer="memorialViewer" />
        <!-- ── Always visible ─────────────────────────────────── -->
        <!-- One card: the header, closed underneath by the six ability boxes -->
        <div ref="sheetCard" class="rounded-lg border border-border bg-card overflow-hidden">
          <PlayerCharacterHeader
            :member="member"
            :wildshape="activeWildshape ?? undefined"
            :beast-speed="beastMonster?.stat_block?.speed"
            :hide-player-actions="hidePlayerActions || isMindingThis"
            :rolls="rolls"
            @level-up="emit('level-up')"
            @roll-initiative="rollInitiative"
          >
            <template #conditions>
              <PlayerConditions :member="member" @roll="onChildRoll" />
            </template>
          </PlayerCharacterHeader>
          <AbilityScoreTable
            v-if="!sessionUnknown && !inPlay"
            layout="sheet"
            :scores="effectiveScores"
            :saves="saves"
            :roll-mode-picker="true"
            :check-extras="abilityCheckExtras"
            @roll-ability="rollAbility"
            @roll-save="rollSave"
          />
        </div>

        <!-- Tracks (custom + built-in rule trackers) -->
        <PlayerTracksSection
          v-if="resolvedMemberId"
          :member-id="resolvedMemberId"
          :custom-trackers="customTrackers"
        />

        <!-- Shapeshifter appearance controls (only visible to the player themselves) -->
        <PlayerAppearanceSection
          v-if="canShapeshift && member"
          :member="member"
        />
      </div>

      <div class="min-w-0 space-y-4" data-testid="sheet-main">
        <!-- Which tabs lead depends on whether the table is sitting; wait for that rather than draw one and swap it. -->
        <ListSkeleton v-if="sessionUnknown" variant="stack" :count="3" />
        <template v-else>
          <!-- ── Tabs + Export Sheet ──────────────────────────── -->
          <!-- The tab row sticks to the top of the sheet's scroller, beneath the hit point strip while that is
               showing, so scrolling never leaves the tabs half under it. It is its own block (a sticky box
               stays inside its parent, and a row shared with the actions would end with them).
               It is a band the width of the page, in the page's own colour, so whatever scrolls under it
               goes under all of it: a tab row only as wide as its tabs left the Roll with row half
               showing beside it, "Disadvantage" cut in two (#1437 y9). -->
          <div
            class="sticky z-10 border-b border-border/50 bg-background py-2"
            :style="{ top: `${hpStripHeight}px` }"
          >
            <!-- On a phone the tabs span the page like the cards around them. -->
            <SegmentedControl
              v-model="activeTab"
              :options="tabOptions"
              variant="ghost"
              size="sm"
              :block="isPhone"
              class="rounded-md border border-border/50 bg-muted/40 p-1"
            />
          </div>
          <div v-if="!hidePlayerActions && !isMindingThis && member" class="flex items-center gap-2 sm:justify-end">
            <AppButton v-if="!tableUi.playingAs" to="/play/champions" variant="subtle" size="sm" class="max-sm:flex-1 pointer-coarse:min-h-11" label="My Characters" />
            <AppButton :to="{ name: 'play-character-sheet' }" variant="subtle" size="sm" class="max-sm:flex-1 pointer-coarse:min-h-11" label="Export Sheet" />
            <OverflowMenu
              v-if="ownerMenuItems.length"
              :label="`More actions for ${member.name}`"
              :items="ownerMenuItems"
              @select="onOwnerMenu"
            />
          </div>

          <!-- Skills -->
          <PlayerSkillsTab
            v-if="activeTab === 'skills'"
            :member="member"
            :override-scores="overrideScores"
            :rolls="rolls"
            @roll="onChildRoll"
          />

          <!-- Features -->
          <PlayerFeaturesTab
            v-else-if="activeTab === 'features'"
            :member="member"
            :wildshape-monster="beastMonster ?? undefined"
            :is-owner="isOwner"
            :can-manage="canManage"
            :minding="isMindingThis"
          />

          <!-- Combat -->
          <PlayerCombatTab
            v-else-if="activeTab === 'combat'"
            :member="member"
            :wildshape-monster="beastMonster ?? undefined"
            :rolls="rolls"
            @roll="onChildRoll"
          />

          <!-- Inventory (DM only: the player has it in their nav) -->
          <CharacterInventory
            v-else-if="activeTab === 'inventory'"
            :member-id="resolvedMemberId ?? null"
            :show-stash="false"
          />

          <!-- Lore -->
          <PlayerLoreTab
            v-else-if="activeTab === 'lore'"
            :member="member"
            :is-owner="isOwner"
          />

          <!-- Wild Shape -->
          <PlayerWildShapeTab
            v-else-if="activeTab === 'wildshape'"
            :member="member"
            :can-manage="canManage"
          />

          <!-- Kin (#1083). The DM's party page passes a memberId and edits; the player portal
               (and the DM playing it) reads only what the player may know. -->
          <FamilyBlock
            :person="personKey('pc', member.id)"
            :player="!props.memberId"
            :title="props.memberId ? 'Family' : 'Your family'"
            framed
          />
        </template>
      </div>
    </div>

    <RollToast :result="lastRoll" />

    <HandOverDialog
      v-if="handOverOpen && member && campaign.activeCampaignId"
      open
      :member="member"
      :campaign-id="campaign.activeCampaignId"
      @close="handOverOpen = false"
    />
    <SetDownDialog v-if="retireOpen && member" open mode="retired" :member="member" @close="retireOpen = false" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, defineAsyncComponent, watch, onBeforeUnmount, provide } from "vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import { sheetMember } from "./sheetMember";
import { useRoute, useRouter } from "vue-router";
import { INVENTORY_LINK, DEFAULT_INVENTORY_LINK } from "@/components/player/inventoryLink";
import { useWildshapeDruid } from "@/composables/player/useWildshapeDruid";
import { usePlayerSessionState } from "@/composables/campaign/useCampaignSession";
import { scrollParentOf } from "@/lib/scrollParent";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { useCampaignStore } from "@/stores/campaign";
import { useParty } from "@/composables/party/useParty";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import { useCharacterRolls } from "@/composables/party/useCharacterRolls";
import type { PartyMember } from "@/types/party.types";
import { useRules, usePlayerVisibleRules } from "@/composables/rules/useRules";
import AppButton from "@/components/common/controls/AppButton.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { lazyPanel } from "@/components/common/feedback/lazyPanel";
import { useBelow } from "@/composables/useBreakpoint";
import AbilityScoreTable from "@/components/common/statblock/AbilityScoreTable.vue";
import RollToast from "@/components/common/feedback/RollToast.vue";
import CharacterEditionNotice from "@/components/player/CharacterEditionNotice.vue";
import CharacterApprovalNotice from "@/components/player/CharacterApprovalNotice.vue";
import PlayerCharacterHeader from "@/components/player/PlayerCharacterHeader.vue";
import PlayerHpStrip from "@/components/player/PlayerHpStrip.vue";
import PlayerConditions from "@/components/player/PlayerConditions.vue";
import PlayerTracksSection from "@/components/player/PlayerTracksSection.vue";
import CharacterCaretakingNotice from "@/components/player/caretaking/CharacterCaretakingNotice.vue";
import HandOverDialog from "@/components/party/HandOverDialog.vue";
import { useCaretaking } from "@/composables/party/useCaretaking";
import type { OverflowMenuEntry } from "@/components/common/overlays/OverflowMenu.vue";
import FamilyBlock from "@/components/kinship/FamilyBlock.vue";
import { personKey } from "@/lib/kinship/keys";
import PlayerSkillsTab from "@/components/player/PlayerSkillsTab.vue";
import { useCharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { holdsUnlock } from "@/rules/features/unlocks";
import { activeEffectsOf } from "@/rules/activeEffects";
import { useWornGear } from "@/composables/party/useWornGear";
import OverflowMenu from "@/components/common/overlays/OverflowMenu.vue";
import MemorialBanner from "@/components/memorials/MemorialBanner.vue";
import { useCampaignMemorials } from "@/composables/memorials/useMemorials";

// Skills is the tab the sheet opens on between sessions and stays static; the others, the
// shapeshifter section and the retire dialog load when first shown.

const PlayerCombatTab = lazyPanel(() => import("@/components/player/PlayerCombatTab.vue"));
const PlayerFeaturesTab = lazyPanel(() => import("@/components/player/PlayerFeaturesTab.vue"));
const PlayerAppearanceSection = defineAsyncComponent(() => import("@/components/player/PlayerAppearanceSection.vue"));
const CharacterInventory = lazyPanel(() => import("@/components/inventory/CharacterInventory.vue"));
const PlayerLoreTab = lazyPanel(() => import("@/components/player/PlayerLoreTab.vue"));
const PlayerWildShapeTab = lazyPanel(() => import("@/components/player/PlayerWildShapeTab.vue"));
const SetDownDialog = defineAsyncComponent(() => import("@/components/memorials/SetDownDialog.vue"));

const props = defineProps<{
  memberId?: string;
  hidePlayerActions?: boolean;
  /** The DM's character page: adds an Inventory tab and points "open inventory" links at it. */
  showInventory?: boolean;
}>();
const emit = defineEmits<{ (e: "level-up"): void }>();

const auth = useAuthStore();
const tableUi = useTableUiStore();
const campaign = useCampaignStore();

// The character is resolved first so its ruleset scope is provided before any
// composable below (or any child) reads an edition. See useRuleset.ts.
const { data: partyMembers, isPending: partyPending } = useParty();
const resolvedMemberId = computed(() =>
  props.memberId ?? (tableUi.playingAsMemberId ?? auth.linkedPartyMemberId),
);
const shown = computed(() => sheetMember(resolvedMemberId.value, partyMembers.value, partyPending.value));
const member = computed<PartyMember | null>(() => (shown.value.state === "member" ? shown.value.member : null));
const memberLoading = computed(() => shown.value.state === "loading");
provideCharacterRuleset(() => member.value);

// playing a character gets all rules; players get only player-visible ones.
const { data: dmRules }     = useRules();
const { data: playerRules } = usePlayerVisibleRules();
const customTrackers = computed(() => {
  const rules = tableUi.playingAs ? (dmRules.value ?? []) : (playerRules.value ?? []);
  return rules
    .filter((r) => r.tracker !== null)
    .map((r) => ({ ruleId: r.id, def: r.tracker! }));
});

// ── Rolls and Wild Shape ───────────────────────────────────────────────────────
// Ability checks, saves, the Wild Shape form's scores, conditions and the roll
// toast are shared with Hearth: see useCharacterRolls.
const {
  rolls,
  activeWildshape,
  beastMonster,
  effectiveScores,
  overrideScores,
  saves,
  abilityCheckExtras,
  lastRoll,
  onChildRoll,
  rollAbility,
  rollSave,
  rollInitiative,
} = useCharacterRolls(member);

const { isDruid } = useWildshapeDruid(resolvedMemberId, () => member.value);

// Seated: this is the character the signed-in player's seat points at. That is
// true of the owner and of someone looking after it (#1059).
const isSeated = computed(
  () => !tableUi.playingAs && !!auth.linkedPartyMemberId && auth.linkedPartyMemberId === member.value?.id,
);

// ── Looking after a character (#1059) ─────────────────────────────────────────
const handOverOpen = ref(false);
const { loaded: caretakingLoaded, handOver, isMindingThis } = useCaretaking(() => member.value, () => !!props.memberId);
/** Build and story controls: the owner's, not a caretaker's. */
const isOwner = computed(() => isSeated.value && !isMindingThis.value);

// ── Memorial (#982) ───────────────────────────────────────────────────────────
// The sheet stays as it was; a banner says where they are, and the owner may retire.
const { data: memorials } = useCampaignMemorials();
const memorialInEffect = computed(() =>
  member.value && memorials.value
    ? (memorials.value.find((m) => m.party_member_id === member.value?.id && m.restored_at === null) ?? null)
    : null,
);
const memberOwnedByMe = computed(
  () => !!member.value && member.value.owner_user_id !== null && member.value.owner_user_id === auth.user?.id,
);
const memorialViewer = computed<"dm" | "owner" | "other">(() =>
  auth.isDM ? "dm" : memberOwnedByMe.value ? "owner" : "other",
);
const retireOpen = ref(false);
/** Only the owner retires from here; marking a character fallen is the DM's, on the party page. */
const canRetire = computed(() => memberOwnedByMe.value && !tableUi.playingAs && !memorialInEffect.value);

// The owner edits their own character; the DM does when playing it at the table and from the
// party page (the only place a memberId is passed in). Anyone else reads.
const canManage = computed(() => isSeated.value || tableUi.playingAs || !!props.memberId);

const ownerMenuItems = computed<OverflowMenuEntry[]>(() => {
  const m = member.value;
  if (!m) return [];
  const items: OverflowMenuEntry[] = [];
  if (memberOwnedByMe.value && !tableUi.playingAs && caretakingLoaded.value && !handOver.value) {
    items.push({ key: "hand-over", label: `Ask someone to look after ${m.name}` });
  }
  if (canRetire.value) items.push({ key: "retire", label: "Retire…" });
  return items;
});
function onOwnerMenu(key: string) {
  if (key === "hand-over") handOverOpen.value = true;
  else if (key === "retire") retireOpen.value = true;
}

// ── Disguise ───────────────────────────────────────────────────────────────────
// Whoever holds something that unlocks a disguise may take another species' appearance (#911 waves 9 and 10): a species trait, a
// class feature or a feat, a spell on the character, or an item it wears (attuned where it asks), never a flag on the species.
const { granted: grantedFeatures } = useCharacterFeatures(member);
const { wornGearFor } = useWornGear();
const canShapeshift = computed(
  () =>
    member.value !== null &&
    holdsUnlock(engineFeaturesOf(grantedFeatures.value), "disguise", member.value.ruleset, { active: activeEffectsOf(member.value), gear: wornGearFor(member.value.id) }),
);

// ── Tabs ───────────────────────────────────────────────────────────────────────
const ALL_TABS = [
  { id: "skills",    label: "Skills"    },
  { id: "features",  label: "Features"  },
  { id: "combat",    label: "Combat"    },
  { id: "inventory", label: "Inventory" },
  { id: "lore",      label: "Lore"      },
  { id: "wildshape", label: "Wild Shape" },
] as const;
type TabId = (typeof ALL_TABS)[number]["id"];
const isPhone = useBelow("sm");

// ── In play (#1437 y3) ─────────────────────────────────────────────────────────
// While a session runs, a player's sheet leads with Combat and leaves out the ability table the Hearth already shows.
// The layout holds this same query, so it costs no request. The DM's party page is never "in play".
const session = usePlayerSessionState(() => campaign.activeCampaignId);
// `isLoading`, not "no data": with no campaign, or offline, the answer never comes and the sheet must still draw.
const sessionUnknown = computed(() => !props.memberId && session.isLoading.value);
const inPlay = computed(() => !props.memberId && session.data.value?.isRunning === true);
const IN_PLAY_ORDER: readonly TabId[] = ["combat", "features", "skills", "lore"];

// Wild Shape tab is only visible for Druids (or if somehow wildshaped)
const visibleTabs = computed(() => {
  const tabs = ALL_TABS.filter((t) => {
    if (t.id === "inventory") return !!props.showInventory;
    return t.id !== "wildshape" || isDruid.value || !!activeWildshape.value;
  });
  if (!inPlay.value) return tabs;
  const rank = (id: TabId) => (IN_PLAY_ORDER.includes(id) ? IN_PLAY_ORDER.indexOf(id) : IN_PLAY_ORDER.length);
  return tabs.sort((a, b) => rank(a.id) - rank(b.id));
});
// The tab the page opens on is settled once per campaign: a session starting while someone reads must not pull the tab
// out from under them.
const opensOn = ref<TabId>("skills");
watch(
  [() => campaign.activeCampaignId, sessionUnknown],
  () => {
    if (!sessionUnknown.value) opensOn.value = inPlay.value ? "combat" : "skills";
  },
  { immediate: true },
);
// The tab lives in ?tab= so /party/<id>?tab=inventory deep-links, and so the sheet's
// "open inventory" links can switch it. Read each time, never copied, so a followed link
// changes the tab.
const route = useRoute();
const router = useRouter();
const activeTab = computed<TabId>({
  get() {
    const asked = route.query.tab;
    return visibleTabs.value.find((t) => t.id === asked)?.id ?? opensOn.value;
  },
  set(tab) {
    void router.replace({ query: { ...route.query, tab } });
  },
});
provide(INVENTORY_LINK, props.showInventory ? { query: { tab: "inventory" } } : DEFAULT_INVENTORY_LINK);
const tabOptions = computed(() => visibleTabs.value.map((t) => ({ value: t.id, label: t.label })));

// ── Hit points strip ──────────────────────────────────────────────────────────
// The header's hit point row is watched against the sheet's scroller; once it has
// scrolled off the top, the strip takes over so damage never needs a scroll back.
const sheetCard = ref<HTMLElement | null>(null);
const hpRowOutOfSight = ref(false);
/** The strip's height while shown; the tab row sticks this far below the scroller's top. */
const hpStripHeight = ref(0);
let hpRowObserver: IntersectionObserver | null = null;

watch(sheetCard, (card) => {
  hpRowObserver?.disconnect();
  hpRowObserver = null;
  const row = card?.querySelector("[data-hp-row]");
  if (!card || !row || typeof IntersectionObserver === "undefined") return;
  hpRowObserver = new IntersectionObserver(
    ([entry]) => {
      const top = entry.rootBounds?.top ?? 0;
      hpRowOutOfSight.value = !entry.isIntersecting && entry.boundingClientRect.bottom <= top;
    },
    { root: scrollParentOf(card), threshold: 0 },
  );
  hpRowObserver.observe(row);
}, { flush: "post" });

onBeforeUnmount(() => {
  hpRowObserver?.disconnect();
});
</script>

