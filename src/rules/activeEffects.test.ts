import { describe, expect, it } from "vitest";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import { activeEffectsOf, effectsOfEntry, endsText, putsOnCasterOnly, putsSomethingOn, whileActiveError, whileActiveOf } from "./activeEffects";

const SPEED: PassiveEffect = { kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: 10 }] };

describe("what a spell puts on somebody", () => {
  // Bug caught: a spell with nothing the rules can do still asking whom it goes on.
  it("is nothing for an empty list, and for effects the engine cannot read", () => {
    expect(putsSomethingOn({ while_active: [] })).toBe(false);
    expect(putsSomethingOn({})).toBe(false);
    expect(putsSomethingOn({ while_active: [{ kind: "no_such_kind" } as never] })).toBe(false);
    expect(putsSomethingOn({ while_active: [SPEED] })).toBe(true);
  });

  // Bug caught: one unreadable effect throwing away the readable ones beside it.
  it("keeps the effects it can read", () => {
    expect(whileActiveOf({ while_active: [SPEED, { kind: "no_such_kind" } as never] })).toEqual([SPEED]);
  });
});

describe("whom a spell goes on without asking", () => {
  // Bug caught: a Self spell asking whom it is on, when its text says only its caster.
  it("a range of Self is the caster alone, a custom range wins over the picked one", () => {
    expect(putsOnCasterOnly({ range: "Self", range_custom: null })).toBe(true);
    expect(putsOnCasterOnly({ range: "Touch", range_custom: null })).toBe(false);
    expect(putsOnCasterOnly({ range: "Special", range_custom: null })).toBe(false);
    expect(putsOnCasterOnly({ range: "Sight", range_custom: null })).toBe(false);
    expect(putsOnCasterOnly({ range: "Special", range_custom: "Self" })).toBe(true);
    expect(putsOnCasterOnly({ range: "Self", range_custom: "30 feet" })).toBe(false);
  });
});

describe("what lasts on a character", () => {
  // Bug caught: a row cached before the column existed throwing on `.map`.
  it("is none for a row that has no list", () => {
    expect(activeEffectsOf({})).toEqual([]);
  });

  it("reads an entry's effects as the rules do, and says when it ends", () => {
    expect(effectsOfEntry({ effects: [SPEED] })).toEqual([SPEED]);
    expect(endsText("concentration")).toBe("Until you stop concentrating");
    expect(endsText("short_rest")).toBe("Until a rest");
    expect(endsText("long_rest")).toBe("Until a long rest");
    expect(endsText("dismissed")).toBe("Until ended");
  });
});

describe("whileActiveError", () => {
  // Bug caught: a spell saved with an unfinished effect, which the app would then leave out on read and never say why.
  it("names an effect that is not finished, and passes a finished one and none", () => {
    expect(whileActiveError([])).toBeNull();
    expect(whileActiveError([SPEED])).toBeNull();
    expect(whileActiveError([{ kind: "speed", mode: "fly", op: "add", value: [{ kind: "flat", value: Number.NaN }] }])).toContain("not finished");
  });
});

describe("endsText for a DM's ruling", () => {
  // Bug caught: a ruling that lasts until the DM takes it back reading as "Until ended", as if the player could end it.
  it("says who ends a DM's ruling, and that a next-roll one ends with their roll", () => {
    expect(endsText("dismissed", "dm")).toBe("Until the DM removes it");
    expect(endsText("dismissed")).toBe("Until ended");
    expect(endsText("next_roll", "dm")).toBe("Until their next d20 roll");
  });
});
