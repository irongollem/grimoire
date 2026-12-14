import { beforeEach, describe, expect, it, vi } from "vitest";

const useAiCreditsSpy = vi.fn();
const affordable = vi.fn<(credits: number) => boolean>();
vi.mock("@/composables/ai/useAiCredits", () => ({
  useAiCredits: () => {
    useAiCreditsSpy();
    return { affordable };
  },
}));

const toastError = vi.fn();
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: toastError }) }));

const ensureAiNotice = vi.fn<() => Promise<boolean>>();
vi.mock("@/composables/ai/useAiUseGate", () => ({ useAiUseGate: () => ({ ensureAiNotice }) }));

const { useOutOfCredits, outOfCreditsNeeded } = await import("./useOutOfCredits");

describe("useOutOfCredits", () => {
  beforeEach(() => {
    affordable.mockReset();
    toastError.mockReset();
    ensureAiNotice.mockReset().mockResolvedValue(true);
    useOutOfCredits().closeOutOfCredits();
  });

  it("lets an affordable action run without opening the dialog", async () => {
    affordable.mockReturnValue(true);
    const { requireCredits, needed } = useOutOfCredits();
    expect(await requireCredits(4)).toBe(true);
    expect(needed.value).toBeNull();
  });

  it("blocks an unaffordable action and opens the dialog with its cost", async () => {
    affordable.mockReturnValue(false);
    const { requireCredits, needed } = useOutOfCredits();
    expect(await requireCredits(12)).toBe(false);
    expect(needed.value).toBe(12);
  });

  it("refuses an action whose price is not known yet, without offering credits", async () => {
    affordable.mockReturnValue(true);
    const { requireCredits, needed } = useOutOfCredits();
    expect(await requireCredits(null)).toBe(false);
    expect(needed.value).toBeNull();
    expect(toastError).toHaveBeenCalledOnce();
  });

  it("shares one dialog between every caller", async () => {
    affordable.mockReturnValue(false);
    await useOutOfCredits().requireCredits(3);
    expect(useOutOfCredits().needed.value).toBe(3);
  });

  it("exposes the open state without subscribing to the credit queries (#999)", async () => {
    useAiCreditsSpy.mockClear();
    affordable.mockReturnValue(false);
    expect(outOfCreditsNeeded.value).toBeNull();
    await useOutOfCredits().requireCredits(5);
    useAiCreditsSpy.mockClear();
    expect(outOfCreditsNeeded.value).toBe(5);
    expect(useAiCreditsSpy).not.toHaveBeenCalled();
  });

  // #1437 l5: the AI-use notice is asked at the first AI action, through this gate. Not now must
  // drop the action quietly: no credits dialog, no error toast, and nothing spent.
  it("drops the action, with no dialog and no toast, when the DM answers the AI notice with Not now", async () => {
    ensureAiNotice.mockResolvedValue(false);
    affordable.mockReturnValue(false);
    const { requireCredits, needed } = useOutOfCredits();
    expect(await requireCredits(12)).toBe(false);
    expect(needed.value).toBeNull();
    expect(toastError).not.toHaveBeenCalled();
  });
});
