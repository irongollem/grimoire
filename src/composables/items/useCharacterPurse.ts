import { computed, ref, type Ref } from "vue";
import type { PartyMember } from "@/types/party.types";
import { carryCapacity, carrySizeFactor, carryTraitName as carryTraitNameOf } from "@/rules/carryCapacity";
import { effectiveSize } from "@/rules/speciesStats";
import { characterScores } from "@/rules/armorClass";
import { useWornGear } from "@/composables/party/useWornGear";
import { useJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useMemberSpeciesGrants } from "@/composables/features/useSpeciesGrants";
import { ENCUMBERED_AT, HEAVY_AT, burdenOfLoad, carryColorClass, carryPercent as carryPercentOf } from "@/lib/inventory/pack";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useCurrency } from "@/composables/currency/useCurrency";
import { hasCoins, type Coins } from "@/lib/currency/currency";
import { useAdjustPurse, useSetPurseCoin } from "@/composables/items/usePurseWrites";
import { useGiveCoins } from "@/composables/items/useGiveInventory";
import { coinGiveBlocked, giveCoinsLabel, leavesLine } from "@/lib/inventory/coinGive";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { useToast } from "@/composables/useToast";

/**
 * The money and the weight limit of one character: carry capacity (with its override
 * editor), the burden it implies, and the coin purse with its drop-to-chat form.
 * Split out of `CharacterInventory` so the pack component stays about items.
 */
export function useCharacterPurse(member: Ref<PartyMember | null>, totalCarriedWeight: Ref<number>) {
  const { mutateAsync: updatePartyMember } = useUpdatePartyMember();
  const { mutateAsync: adjustPurse } = useAdjustPurse();
  const { mutateAsync: setPurseCoin } = useSetPurseCoin();
  const { sendCurrencyDrop } = useCampaignMessages();
  const toast = useToast();
  const { currency } = useCurrency();
  const { data: activeParty } = useActiveParty();
  const { mutateAsync: giveCoins } = useGiveCoins();
  const { reportChatFailure } = useChatSendFailure();
  const { species: memberSpecies, features: speciesFeatures } = useMemberSpeciesGrants(member);

  // ── Carry capacity ───────────────────────────────────────────────────────────
  const { wornGearFor } = useWornGear();
  const { features: heldFeatures } = useJackOfAllTrades(member);
  // The Strength in effect: a Belt of Giant Strength raises what the character can carry.
  const strength = computed(() => (member.value ? characterScores(member.value, { worn: wornGearFor(member.value.id), features: heldFeatures.value }).str : 10));
  const baseSize = computed(() => (memberSpecies.value ? effectiveSize(memberSpecies.value, member.value?.subrace) : null));
  // The feature that counts the character as one size larger (Powerful Build and its kin) says so as an effect; the
  // line that explains the capacity names it by its own label.
  const carryTraitName = computed(() =>
    member.value ? carryTraitNameOf(baseSize.value, speciesFeatures.value, member.value.ruleset) : null,
  );
  const carryFactor = computed(() =>
    member.value ? carrySizeFactor(baseSize.value, speciesFeatures.value, member.value.ruleset) : 1,
  );
  const effectiveCapacity = computed(() =>
    carryCapacity(strength.value, carryFactor.value, member.value?.carry_capacity_override ?? null),
  );
  const carryPercent = computed(() => carryPercentOf(totalCarriedWeight.value, effectiveCapacity.value));
  const carryColor = computed(() => carryColorClass(carryPercent.value));
  const encumberedThreshold = computed(() =>
    member.value ? strength.value * 5 * carryFactor.value : 0,
  );
  const heavyThreshold = computed(() =>
    member.value ? strength.value * 10 * carryFactor.value : 0,
  );
  // The bands are proportional thirds of the effective capacity (which honours
  // carry_capacity_override), so the markers sit at fixed 1/3 and 2/3 of the bar.
  const encumberedMarkerPct = ENCUMBERED_AT;
  const heavyMarkerPct = HEAVY_AT;
  // Same effective capacity as the bar, so an override never shows a half-full bar
  // under an "Over Encumbered" label.
  const burdenLevel = computed(() => (member.value ? burdenOfLoad(totalCarriedWeight.value, effectiveCapacity.value) : "unencumbered"));

  const editingCapacity = ref(false);
  const capacityDraft = ref("");

  function openCapacityEdit() {
    capacityDraft.value = member.value?.carry_capacity_override ?? "";
    editingCapacity.value = true;
  }

  async function onSaveCapacity(draft: string) {
    capacityDraft.value = draft;
    if (!member.value) return;
    const val = capacityDraft.value.trim() || null;
    await updatePartyMember({ id: member.value.id, update: { carry_capacity_override: val } });
    editingCapacity.value = false;
  }

  function resetCapacity() {
    if (!member.value) return;
    void updatePartyMember({ id: member.value.id, update: { carry_capacity_override: null } });
    editingCapacity.value = false;
  }

  // ── Currency ─────────────────────────────────────────────────────────────────
  const memberCoins = computed((): Coins => member.value?.coins ?? {});

  /** A +/- click: one signed coin, added to whatever the purse holds when it lands. */
  async function adjustCurrency(key: string, delta: number) {
    if (!member.value) return;
    try {
      await adjustPurse({ memberId: member.value.id, delta: { [key]: delta } });
    } catch (error) {
      toast.error(toast.fromError(error, "Couldn't update your coins."));
    }
  }

  /** A typed count for one coin. */
  async function setCurrency(key: string, count: number) {
    if (!member.value) return;
    try {
      await setPurseCoin({ memberId: member.value.id, key, count });
    } catch (error) {
      toast.error(toast.fromError(error, "Couldn't update your coins."));
    }
  }

  const showCoinDrop = ref(false);
  const coinDrop = ref<Coins>({});
  const coinDropHasValue = computed(() => hasCoins(coinDrop.value));
  const coinDropOverLimit = computed(() => coinGiveBlocked(memberCoins.value, coinDrop.value));

  function openCoinDrop() {
    coinDrop.value = {};
    showCoinDrop.value = true;
  }

  async function submitCoinDrop() {
    if (!member.value || !coinDropHasValue.value || coinDropOverLimit.value) return;
    // The coins handed over leave the purse as exactly those coins (no change-making),
    // and only after the drop is posted, so a failed post loses no coin.
    const dropped = { ...coinDrop.value };
    try {
      await sendCurrencyDrop(dropped, member.value.name ?? undefined);
    } catch (e) {
      reportChatFailure(e, "drop the coins to the chat");
      return;
    }
    // The drop leaves as a debit of exactly those coins, not a rewrite of the purse.
    const debit: Coins = Object.fromEntries(Object.entries(dropped).map(([key, n]) => [key, -n]));
    try {
      await adjustPurse({ memberId: member.value.id, delta: debit });
    } catch (error) {
      toast.error(toast.fromError(error, "The drop was posted, but couldn't take the coins from your purse."));
    }
    showCoinDrop.value = false;
  }

  // ── Giving coins to another character (#1112) ────────────────────────────────
  const showCoinGive = ref(false);
  const coinGive = ref<Coins>({});
  const coinGiveTo = ref("");
  /** Everyone still at the table but this character: the fallen and retired are not paid (#1289), and the stash is not a person to hand coin to. */
  const coinGiveRecipients = computed(() =>
    (activeParty.value ?? []).filter((m) => m.id !== member.value?.id),
  );
  const coinGiveRecipient = computed(
    () => coinGiveRecipients.value.find((m) => m.id === coinGiveTo.value) ?? null,
  );
  const coinGiveCanSend = computed(
    () =>
      coinGiveRecipient.value !== null &&
      hasCoins(coinGive.value) &&
      !coinGiveBlocked(memberCoins.value, coinGive.value),
  );
  // The viewer's own character reads "you"; anyone else's purse (the DM's view) names them.
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  const isOwnPurse = computed(() => {
    const own = tableUi.playingAsMemberId ?? auth.linkedPartyMemberId;
    return !!member.value && member.value.id === own;
  });
  const coinGiveLeaves = computed(() =>
    leavesLine(memberCoins.value, coinGive.value, currency.value, isOwnPurse.value ? null : (member.value?.name ?? null)),
  );
  const coinGiveLabel = computed(() => giveCoinsLabel(coinGive.value, coinGiveRecipient.value?.name ?? null, currency.value));

  function openCoinGive() {
    coinGive.value = {};
    // Nobody is picked for you. Starting on the first other character sent coins
    // to whoever that was when the DM meant someone else (13 Nov 2026).
    coinGiveTo.value = "";
    showCoinGive.value = true;
  }

  async function submitCoinGive() {
    const to = coinGiveRecipient.value;
    if (!member.value || !to || !coinGiveCanSend.value) return;
    try {
      await giveCoins({ fromMemberId: member.value.id, toMemberId: to.id, coins: coinGive.value });
    } catch {
      return; // useGiveCoins has already toasted; keep the form so nothing typed is lost
    }
    showCoinGive.value = false;
  }

  return {
    showCoinGive,
    coinGive,
    coinGiveTo,
    coinGiveRecipients,
    coinGiveCanSend,
    coinGiveLeaves,
    coinGiveLabel,
    openCoinGive,
    submitCoinGive,
    carryTraitName,
    effectiveCapacity,
    carryPercent,
    carryColor,
    encumberedThreshold,
    heavyThreshold,
    encumberedMarkerPct,
    heavyMarkerPct,
    burdenLevel,
    editingCapacity,
    capacityDraft,
    openCapacityEdit,
    onSaveCapacity,
    resetCapacity,
    memberCoins,
    adjustCurrency,
    setCurrency,
    showCoinDrop,
    coinDrop,
    coinDropHasValue,
    coinDropOverLimit,
    openCoinDrop,
    submitCoinDrop,
  };
}
