// The account menu's body, loaded on demand, with what shows while it loads and when it will not. The rail has its own
// file (lazyRail.ts): it imports AccountMenu, which imports this. The fallbacks are render functions rather than SFCs:
// they sit in the entry bundle (a failed chunk cannot fetch its own error message), where every byte is counted.
import { defineAsyncComponent, h } from "vue";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import { useAuthStore } from "@/stores/auth";

// One promise per chunk, so a prefetch and the component that renders it are the same request. A failed one is
// forgotten, so the next ask tries again.
export function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    pending ??= load().catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}

export const loadAccountMenuPanel = once(() => import("@/components/layout/AccountMenuPanel.vue"));

/** The panel's own size, so nothing jumps when the rows arrive. */
const Loading = () =>
  h("div", { class: "min-h-88 p-3", "data-testid": "account-menu-loading", "aria-busy": "true" }, h(SkeletonBlock, { class: "h-80" }));

/** A way to try again, and Sign out all the same. A plain reload: `reloadApp` would pull the worker update code in here. */
const Failed = {
  setup() {
    const auth = useAuthStore();
    const router = useRouter();
    const signOut = async () => {
      await auth.signOut();
      router.push({ name: "login" });
    };
    return () =>
      h("div", { class: "min-h-88 space-y-2 px-3 py-3", "data-testid": "account-menu-error", role: "alert" }, [
        h("p", { class: "text-caption text-muted-foreground" }, "The menu did not load."),
        h(AppButton, { variant: "outline", size: "sm", label: "Reload", onClick: () => window.location.reload() }),
        h(AppButton, { variant: "ghost", size: "sm", label: "Sign out", onClick: signOut }),
      ]);
  },
};

/** The menu's body. Not boot weight: most visits never open it. */
export const AccountMenuPanelLazy = defineAsyncComponent({
  loader: loadAccountMenuPanel,
  loadingComponent: Loading,
  errorComponent: Failed,
  delay: 0,
});
