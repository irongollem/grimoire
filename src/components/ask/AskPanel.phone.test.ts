// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, h, ref } from "vue";
import { useAskUiStore } from "@/stores/ui/ask";
import { _resetModalStack, useModalStack } from "@/components/common/overlays/modalStack";

// The AI-use notice (#1437 l5): `notice.answer` is what the DM chose; true is "already acknowledged".
const notice = vi.hoisted(() => ({ answer: true }));
vi.mock("@/composables/ai/useAiUseGate", () => ({ useAiUseGate: () => ({ ensureAiNotice: async () => notice.answer }) }));
vi.mock("vue-router", async () => ({ useRoute: () => ({ fullPath: "/x", path: "/x", query: {}, meta: {} }), useRouter: () => ({ push: vi.fn() }), RouterLink: (await import("@/test/routerLinkStub")).RouterLinkStub }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useIsMobile: () => ref(true) }));
vi.mock("@/lib/motion", () => ({ railTransition: () => ({}), drawerTransition: () => ({}), prefersReducedMotion: () => true }));
vi.mock("@/composables/ai/useOutOfCredits", () => ({ useOutOfCredits: () => ({ openOutOfCredits: vi.fn() }) }));
vi.mock("@/composables/ask/askUsage", () => ({ useAskUsage: () => ({ freeLeft: ref(5), refetch: vi.fn() }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1", activeCampaign: { name: "K" } }) }));
vi.mock("@/ai/ask/useAskAdapters", () => ({ useAskAdapters: () => ({ adapterFor: () => undefined, hasAdapter: () => false, loadAdapter: async () => undefined, screenFor: () => undefined }) }));

vi.mock("@/composables/voices/useTableVoice", async (importOriginal) => ({ ...(await importOriginal<object>()), useTableVoiceRates: () => ({ data: ref(undefined) }) }));

vi.mock("@/composables/canon/useStatBlockBinding", () => ({ useStatBlockBinder: () => async () => ({ ok: true, text: "" }) }));
vi.mock("@/composables/ask/useAskWalkPorts", async () => {
  const { fakeWalkPorts } = await import("@/test/askWalkPorts");
  return { useAskWalkPorts: () => fakeWalkPorts().ports };
});
vi.mock("@/components/ask/AskGreeting.vue", () => ({ default: { template: '<p data-testid="ask-greeting-stub" />' } }));

vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanAskInWords: () => ref(true) }));
vi.mock("@/components/ask/FamiliarShelf.vue", () => ({ __esModule: true, default: { template: "<div />" } }));
vi.mock("@/composables/ask/useFamiliarTables", () => ({ useFamiliarTables: () => ({ ready: ref(false), failed: ref(false), resolve: () => null }) }));

import AskPanel from "./AskPanel.vue";

const stubs = { Teleport: true, Transition: false, RouterLink: { template: "<a><slot /></a>" } };

/** What a dialog opened from inside the sheet does: claims its layer in the modal stack, like every AppModal. */
const Dialog = defineComponent({
  props: { open: { type: Boolean, required: true } },
  setup(props) {
    const z = useModalStack(() => props.open);
    return () => h("div", { "data-testid": "dialog", style: { zIndex: z.value ?? undefined } });
  },
});

describe("AskPanel on a phone", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    _resetModalStack();
  });
  afterEach(() => _resetModalStack());

  // Bug caught: the sheet sat at a fixed z-[910] while every dialog starts at 200, so the "Start over?" confirm, the
  // paywalls and the report form opened behind the sheet and a tap closed the sheet with the promise pending.
  it("paints below a dialog opened from inside it, and above a modal it was opened from", async () => {
    const before = mount(Dialog, { props: { open: true } });
    const wrapper = mount(AskPanel, { global: { stubs } });
    useAskUiStore().openPanel();
    await flushPromises();
    const sheet = wrapper.find('[role="dialog"]').element as HTMLElement;
    const sheetZ = Number(sheet.style.zIndex);
    const beforeZ = Number((before.find('[data-testid="dialog"]').element as HTMLElement).style.zIndex);
    expect(sheetZ).toBeGreaterThan(beforeZ);
    const after = mount(Dialog, { props: { open: true } });
    expect(Number((after.find('[data-testid="dialog"]').element as HTMLElement).style.zIndex)).toBeGreaterThan(sheetZ);
  });
});
