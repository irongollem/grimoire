import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";

const { rpc, push } = vi.hoisted(() => ({ rpc: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc } }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn(async () => undefined) }) }));
// The payload is `buildLevelUpPayload`'s own business (tested beside it); here only what happens around the RPC matters.
const PAYLOAD = { memberUpdate: { level_record: {} }, classOp: { op: "add" }, spellRows: [] };
vi.mock("./buildLevelUpPayload", () => ({ buildLevelUpPayload: () => PAYLOAD }));

import { useLevelUpConfirm, type ConfirmOptions } from "./useLevelUpConfirm";

const c = <T>(value: T) => computed(() => value);
function options(extra: Partial<ConfirmOptions> = {}): ConfirmOptions {
  return {
    member: { id: "pm1", unspent_levels: 1 } as ConfirmOptions["member"],
    backRoute: "/play/character",
    nextLevel: c(1), hpGain: c(0),
    needsSubclassChoice: c(false), picks: c({}) as ConfirmOptions["picks"],
    isAddingNewClass: c(true), newClassProficiencyGrants: c([]), memberClass: c("Fighter"),
    chosenExistingEntry: c(null), existingClassOptions: c([]),
    hpMode: ref("average"), rolledHp: ref(null), subclassInput: ref(""), subclassDefinitionId: c(null),
    selectedSpellIds: ref(new Set<string>()), selectedCantripIds: ref(new Set<string>()),
    newClassName: ref("Fighter"), newClassDefinitionId: c("def"), newClassDefinitionKind: c("system"),
    subclassVariant: c(null), existingSpellIds: c(new Set<string>()),
    featureGrants: c([]), featureSpells: c({}) as ConfirmOptions["featureSpells"], hpMaxRise: c(0), firstClass: c(null),
    ...extra,
  };
}

describe("confirming a level", () => {
  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ error: null });
    push.mockReset();
  });

  it("applies the level through apply_level_up and, from creation, goes on instead of leaving for the sheet", async () => {
    const onDone = vi.fn();
    await useLevelUpConfirm(options({ onDone })).confirm();
    expect(rpc).toHaveBeenCalledWith("apply_level_up", expect.objectContaining({ p_member_id: "pm1", p_member_update: PAYLOAD.memberUpdate, p_class_op: PAYLOAD.classOp }));
    expect(onDone).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });

  it("does not go on when the level was refused", async () => {
    rpc.mockResolvedValue({ error: { message: "refused" } });
    const onDone = vi.fn();
    const { confirm, error } = useLevelUpConfirm(options({ onDone }));
    await confirm();
    expect(onDone).not.toHaveBeenCalled();
    expect(error.value).not.toBe("");
  });

  it("returns to the sheet after a level-up outside creation", async () => {
    await useLevelUpConfirm(options()).confirm();
    expect(push).toHaveBeenCalledWith("/play/character");
  });

  // Bug caught: a character arriving with several levels (a table at party level 5) was sent back to the sheet after the first,
  // holding four levels it had to find its own way to spend.
  it("goes on to the next level while the character still holds one", async () => {
    await useLevelUpConfirm(options({ member: { id: "pm1", unspent_levels: 3 } as ConfirmOptions["member"] })).confirm();
    expect(push).toHaveBeenCalledWith("/play/character/levelup?memberId=pm1");
  });

  it("returns to the sheet once the last held level is spent", async () => {
    await useLevelUpConfirm(options({ member: { id: "pm1", unspent_levels: 1 } as ConfirmOptions["member"] })).confirm();
    expect(push).toHaveBeenCalledWith("/play/character");
  });
});
