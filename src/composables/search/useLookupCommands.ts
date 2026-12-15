import { computed, type ComputedRef, type Ref } from "vue";
import { useRouter } from "vue-router";
import { useVisibleNav } from "@/composables/nav/useVisibleNav";
import { useAbove } from "@/composables/useBreakpoint";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { createCommands, matchCommands, matchPages, type LookupCommand } from "@/lib/search/lookupCommands";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useEncounterRunStore } from "@/stores/encounterRun";

/** The pages and actions Look up offers for what is typed (#1437). It describes them; the caller carries out `run`. */
export function useLookupCommands(query: Ref<string>): {
  pages: ComputedRef<LookupCommand[]>;
  actions: ComputedRef<LookupCommand[]>;
} {
  const router = useRouter();
  const auth = useAuthStore();
  const campaign = useCampaignStore();
  const run = useEncounterRunStore();
  const { pages } = useVisibleNav();
  const { isRunning } = useSessionActions();

  // Width is the nav's own call: what the phone's menu leaves out (`desktopOnly`), Look up leaves out too.
  const wideEnough = useAbove("md");
  const reachable = computed(() =>
    pages.value.filter((item) => (!item.requiresCampaign || !!campaign.activeCampaignId) && (!item.desktopOnly || wideEnough.value)),
  );

  /** A route of its own: `/x/new` also matches `/x/:id`, which would open a record called "new". */
  const hasRoute = (path: string) => router.resolve(path).matched.at(-1)?.path === path;

  const command = (name: NonNullable<LookupCommand["run"]>, label: string): LookupCommand => ({
    id: `run:${name}`,
    kind: "action",
    label,
    detail: null,
    run: name,
  });

  const available = computed((): LookupCommand[] => {
    if (!auth.isDM) return [];
    const list = createCommands(reachable.value, hasRoute);
    if (campaign.activeCampaignId) {
      list.push(command("quick-create", "Quick create"));
      list.push(isRunning.value ? command("end-session", "End session") : command("start-session", "Start session"));
    }
    // The run outlives a campaign switch, so it has to be this campaign's fight.
    if (run.started && run.campaignId === campaign.activeCampaignId) list.push(command("reroll-initiative", "Roll initiative"));
    return list;
  });

  return {
    pages: computed(() => matchPages(reachable.value, query.value)),
    actions: computed(() => matchCommands(available.value, query.value)),
  };
}
