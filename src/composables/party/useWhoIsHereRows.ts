import { computed } from "vue";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useHeroPresence } from "@/composables/party/useHeroPresence";
import { whoIsHere, type HeroStatus } from "@/lib/encounters/whoIsHere";

export interface WhoIsHereHero {
  partyMemberId: string;
  name: string;
  portraitUrl: string | null;
  portraitFocalPoint: { x: number; y: number } | null;
}

const WORDS: Record<HeroStatus, string> = {
  here: "Here",
  away: "Away",
  unknown: "Checking",
  no_player: "No player",
  stand_in: "AI stand-in",
};

/**
 * One row per hero with their presence, and the count over them: what the fight
 * runner's header and the live session sheet both show.
 */
export function useWhoIsHereRows(heroes: () => WhoIsHereHero[], testRun: () => boolean) {
  const presence = useHeroPresence();
  const { data: party } = useActiveParty();
  const { isRunning, loaded } = useCampaignSession();

  const seats = computed(() => {
    const presenceOf = presence.value;
    return presenceOf && heroes().map((hero) => ({ hero, ...presenceOf(hero.partyMemberId) }));
  });
  const summary = computed(() =>
    whoIsHere(seats.value?.map((seat) => seat.status), { testRun: testRun(), sessionOpen: loaded.value ? isRunning.value : undefined }),
  );
  const rows = computed(() =>
    heroes().map((hero, index) => {
      const seat = seats.value?.[index];
      const status: HeroStatus = seat?.status ?? "unknown";
      const unplayed = status === "no_player" || status === "stand_in";
      return {
        ...hero,
        status,
        unplayed,
        word: WORDS[status],
        // With no player connected the whole row dims, the unplayed heroes with it.
        faded: status === "away" || summary.value.kind === "waiting",
        playerName:
          status === "no_player"
            ? null
            : // The name the Dungeon Master gave the player, as the runner's rows say it; the account's where there is none.
            (party.value?.find((member) => member.id === hero.partyMemberId)?.player_name || seat?.accountName || null),
      };
    }),
  );

  return { summary, rows };
}

export type WhoIsHereRow = ReturnType<typeof useWhoIsHereRows>["rows"]["value"][number];
