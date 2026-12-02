import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, ref } from "vue";
import type { Spell } from "@/types/spell.types";

const put = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), fromError: (e: unknown) => String(e) }));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: ref([{ id: "a", name: "Ayla" }, { id: "b", name: "Brann" }, { id: "c", name: "Cole" }]) }),
  usePutSpellEffect: () => ({ mutateAsync: put, isPending: ref(false) }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));

import { useSpellEffectOffer } from "./useSpellEffectOffer";

const SPEED = [{ kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: 10 }] }];
const spell = (over: Partial<Spell>): Spell => ({ id: "srd_longstrider", name: "Longstrider", range: "Touch", range_custom: null, while_active: SPEED, ...over }) as unknown as Spell;

beforeEach(() => {
  put.mockReset();
  put.mockResolvedValue(undefined);
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("useSpellEffectOffer", () => {
  // Bug caught: every cast opening the question, including a spell that does nothing the rules can act on.
  it("asks about nothing for a spell with no effect while it lasts", async () => {
    const offer = useSpellEffectOffer();
    await offer.afterCast(spell({ while_active: [] }), "a");
    expect(offer.dialog.value.open).toBe(false);
    expect(put).not.toHaveBeenCalled();
  });

  // Bug caught: a Self spell (Disguise Self) asking whom it is on, when it is on its caster and nobody else.
  it("puts a Self spell on its caster without asking", async () => {
    const offer = useSpellEffectOffer();
    await offer.afterCast(spell({ range: "Self" }), "b");
    expect(offer.dialog.value.open).toBe(false);
    expect(put).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledWith({ casterId: "b", spellId: "srd_longstrider", targetId: "b" });
  });

  // Bug caught: the caster buried in the list (the spell is on them most of the time), or the question never opening.
  it("asks for any other range, listing the caster first", async () => {
    const offer = useSpellEffectOffer();
    void offer.afterCast(spell({}), "c");
    await flushPromises();
    expect(offer.dialog.value.open).toBe(true);
    expect(offer.dialog.value.spellName).toBe("Longstrider");
    expect(offer.dialog.value.candidates.map((c) => c.id)).toEqual(["c", "a", "b"]);
    expect(put).not.toHaveBeenCalled();
  });

  // Bug caught: only the first of several chosen characters getting it, or the caster waiting on a question that never settles.
  it("puts it on each character chosen, then settles the cast", async () => {
    const offer = useSpellEffectOffer();
    let settled = false;
    void offer.afterCast(spell({}), "a").then(() => (settled = true));
    await flushPromises();
    expect(settled).toBe(false);
    await offer.confirm(["a", "c"]);
    await flushPromises();
    expect(put.mock.calls.map(([args]) => args.targetId)).toEqual(["a", "c"]);
    expect(settled).toBe(true);
    expect(offer.dialog.value.open).toBe(false);
    expect(toast.success).toHaveBeenCalledWith("Longstrider is on Ayla, Cole.");
  });

  // Bug caught: Not now leaving the cast hanging, so a scroll was never used up and its panel never closed.
  it("settles the cast when the question is dismissed, and puts it on nobody", async () => {
    const offer = useSpellEffectOffer();
    let settled = false;
    void offer.afterCast(spell({}), "a").then(() => (settled = true));
    await flushPromises();
    offer.dismiss();
    await flushPromises();
    expect(settled).toBe(true);
    expect(put).not.toHaveBeenCalled();
  });

  // Bug caught: the panel closed while it asked (the item panel, a route change) left the cast waiting for good, a scroll never used up.
  it("settles the cast when the screen that asks goes away", async () => {
    const scope = effectScope();
    const offer = scope.run(() => useSpellEffectOffer())!;
    let settled = false;
    void offer.afterCast(spell({}), "a").then(() => (settled = true));
    await flushPromises();
    scope.stop();
    await flushPromises();
    expect(settled).toBe(true);
  });

  // Bug caught: a refused put (the concentration was not set, the target is at another table) swallowed, so the player believed it was on.
  it("tells a refused put", async () => {
    put.mockRejectedValueOnce(new Error("This spell lasts while its caster concentrates on it"));
    const offer = useSpellEffectOffer();
    await offer.afterCast(spell({ range: "Self" }), "a");
    expect(toast.error).toHaveBeenCalledWith("Error: This spell lasts while its caster concentrates on it");
    expect(toast.success).not.toHaveBeenCalled();
  });
});
