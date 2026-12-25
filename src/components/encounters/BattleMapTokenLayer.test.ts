// Performance regression guards for BattleMapTokenLayer.
//
// The /simplify pass made dragging one token cheap by adding per-token
// render-key memoization (only redraw a token's canvas when its visual
// inputs change) and O(1) monster/faction lookups. These tests pin those
// invariants so a future refactor — e.g. adding a new prop to the render
// key, or reverting to Array.find — doesn't silently reintroduce the
// "drag one token, redraw all N" thrash.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";

const beastArt = vi.hoisted(() => ({ byId: new Map<string, { image_url: string | null }>() }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({
  useMonstersByIds: () => ({ data: { value: beastArt.byId } }),
}));
vi.mock("@/lib/storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storage")>()),
  loadImageProvenance: vi.fn(async (key: { bucket: string; stem: string }) =>
    key.stem === "u/ai" ? { model: "gpt-image-2", provider: "openai", edited: false } : null,
  ),
}));
vi.mock("@/lib/tokenRenderer", () => ({
  drawToken: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/lib/motion", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/motion")>()),
  travel: vi.fn(() => Promise.resolve()),
}));

import { drawToken } from "@/lib/tokenRenderer";
import { travel } from "@/lib/motion";
import { forgetAiArtAnswers, useHideAiArt } from "@/composables/ai/useHideAiArt";
import BattleMapTokenLayer from "./BattleMapTokenLayer.vue";
import type { RunCombatant, FactionDef } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";

const drawTokenMock = vi.mocked(drawToken);

function combatant(id: string, monsterId: string, factionId = "enemy"): RunCombatant {
  return {
    instance_id: id,
    type: "monster",
    name: id,
    faction_id: factionId,
    initiative: null,
    hp: 10,
    max_hp: 10,
    ac: "12",
    conditions: [],
    curses: [],
    death_saves: { successes: 0, failures: 0 },
    monster_id: monsterId,
    dex_mod: 0,
    portrait_url: null,
    portrait_focal_point: null,
    position: { x: 0, y: 0 },
  };
}

function monster(id: string, name: string, size: Monster["size"] = "medium"): Monster {
  return {
    id,
    user_id: "u",
    name,
    monster_type: "humanoid",
    size,
    alignment: "neutral",
    habitat: null,
    source: null,
    tags: [],
    stat_block: {},
    description: null,
    image_url: null,
    portrait_focal_point: null,
    created_at: "",
    updated_at: "",
  } as unknown as Monster;
}

const factions: FactionDef[] = [
  { id: "enemy", name: "Enemy", color: "#dc2626", hostile_to: [] },
  { id: "ally", name: "Ally", color: "#16a34a", hostile_to: [] },
];

function baseProps() {
  return {
    hostW: 1000,
    hostH: 600,
    cellPx: 50,
    originX: 0,
    originY: 0,
    combatants: [
      combatant("m-1-0", "goblin"),
      combatant("m-1-1", "goblin"),
      combatant("m-2-0", "ogre"),
    ],
    factions,
    monsters: [monster("goblin", "Goblin"), monster("ogre", "Ogre", "large")],
    npcs: [],
    activeInstanceId: null,
    draggableInstanceIds: null,
    hideHidden: false,
    silhouetteUnseen: false,
  };
}

beforeEach(() => {
  drawTokenMock.mockClear();
});

describe("BattleMapTokenLayer — render-key memoization", () => {
  // The leak this pins: an "unseen" combatant paints a "???" silhouette on
  // its canvas, but the wrapper's native `title` used to carry the real name,
  // so a player hovering the mystery token read "Ash-wight" in a browser
  // tooltip. Found by the #884 review pass.
  it("withholds a silhouetted combatant's name from the label it wears", async () => {
    const props = baseProps();
    const hidden = { ...props.combatants[0], reveal_state: "unseen" as const };
    const wrapper = mount(BattleMapTokenLayer, {
      props: { ...props, combatants: [hidden], silhouetteUnseen: true },
    });
    await nextTick();
    expect(wrapper.find(".token-name").exists()).toBe(false);
    expect(wrapper.find(".token").attributes("aria-label")).toBeUndefined();
  });

  it("still names a revealed combatant on its label", async () => {
    const props = baseProps();
    const wrapper = mount(BattleMapTokenLayer, {
      props: { ...props, combatants: [props.combatants[0]], silhouetteUnseen: true },
    });
    await nextTick();
    expect(wrapper.find(".token-name").text()).toBe(props.combatants[0].name);
  });

  it("draws each token exactly once on initial mount", async () => {
    mount(BattleMapTokenLayer, { props: baseProps() });
    await nextTick();
    await nextTick();
    expect(drawTokenMock).toHaveBeenCalledTimes(3);
  });

  it("does NOT redraw any token's canvas when only a position changes", async () => {
    const wrapper = mount(BattleMapTokenLayer, { props: baseProps() });
    await nextTick();
    await nextTick();
    drawTokenMock.mockClear();

    const next = baseProps().combatants.map((c, i) =>
      i === 0 ? { ...c, position: { x: 5, y: 7 } } : c,
    );
    await wrapper.setProps({ combatants: next });
    await nextTick();
    await nextTick();

    expect(drawTokenMock).not.toHaveBeenCalled();
  });

  it("redraws only the affected token when its faction changes", async () => {
    const wrapper = mount(BattleMapTokenLayer, { props: baseProps() });
    await nextTick();
    await nextTick();
    drawTokenMock.mockClear();

    const next = baseProps().combatants.map((c, i) =>
      i === 0 ? { ...c, faction_id: "ally" } : c,
    );
    await wrapper.setProps({ combatants: next });
    await nextTick();
    await nextTick();

    expect(drawTokenMock).toHaveBeenCalledTimes(1);
  });

  it("redraws only the affected token when its activeTurn changes", async () => {
    const wrapper = mount(BattleMapTokenLayer, { props: baseProps() });
    await nextTick();
    await nextTick();
    drawTokenMock.mockClear();

    await wrapper.setProps({ activeInstanceId: "m-1-1" });
    await nextTick();
    await nextTick();

    expect(drawTokenMock).toHaveBeenCalledTimes(1);
  });
});

describe("BattleMapTokenLayer: a token is the creature's face (2 Dec 2026)", () => {
  // Bug caught: a baked cutout (`token_url`, still inside stored fights' jsonb) or a doll
  // beating the portrait, so the map showed a small whole figure instead of the face.
  it("draws the portrait, cropped to cover with its focal point, even when a stored combatant still carries a cutout", async () => {
    const stored = {
      ...combatant("m-1-0", "goblin"),
      portrait_url: "face.png",
      portrait_focal_point: { x: 40, y: 20 },
      token_url: "cutout.png",
    } as RunCombatant;
    mount(BattleMapTokenLayer, { props: { ...baseProps(), combatants: [stored] } });
    await nextTick();
    await nextTick();

    const entity = drawTokenMock.mock.calls[0][1];
    expect(entity.imageUrl).toBe("face.png");
    expect(entity.imageFit).toBe("cover");
    expect(entity.focalPoint).toEqual({ x: 40, y: 20 });
    expect(entity.figure).toBeUndefined();
  });

  it("drops the portrait's focal point for a mini override, which is another picture", async () => {
    const withPortrait: RunCombatant = { ...combatant("m-1-0", "goblin"), portrait_url: "face.png", portrait_focal_point: { x: 40, y: 20 } };
    mount(BattleMapTokenLayer, {
      props: { ...baseProps(), combatants: [withPortrait], portraitOverrides: new Map([["m-1-0", "mini.png"]]) },
    });
    await nextTick();
    await nextTick();
    expect(drawTokenMock.mock.calls[0][1].focalPoint).toBeNull();
  });
});

describe("BattleMapTokenLayer — mini portrait overrides (frame 13)", () => {
  it("prefers a portrait override over the combatant's own portrait_url", async () => {
    const withPortrait: RunCombatant = { ...combatant("m-1-0", "goblin"), portrait_url: "npc.png" };
    mount(BattleMapTokenLayer, {
      props: {
        ...baseProps(),
        combatants: [withPortrait],
        portraitOverrides: new Map([["m-1-0", "mini.png"]]),
      },
    });
    await nextTick();
    await nextTick();

    expect(drawTokenMock.mock.calls[0][1].imageUrl).toBe("mini.png");
  });

  it("redraws when a portrait override arrives for an otherwise-unchanged combatant", async () => {
    const wrapper = mount(BattleMapTokenLayer, { props: baseProps() });
    await nextTick();
    await nextTick();
    drawTokenMock.mockClear();

    await wrapper.setProps({ portraitOverrides: new Map([["m-1-0", "mini.png"]]) });
    await nextTick();
    await nextTick();

    expect(drawTokenMock).toHaveBeenCalledTimes(1);
  });
});

describe("BattleMapTokenLayer — footprint persistence", () => {
  it("uses combatant.footprint when no monster data is available (player path)", () => {
    // Simulates the player view: liveState combatants carry a baked footprint
    // but the `monsters` prop is empty because players can't read the monsters
    // table. The token must still render at the right footprint.
    const largeCombatant: RunCombatant = {
      ...combatant("m-dragon-0", "dragon"),
      footprint: 3, // Huge — baked at spawn time by the DM's runner.
    };
    const wrapper = mount(BattleMapTokenLayer, {
      props: {
        ...baseProps(),
        combatants: [largeCombatant],
        monsters: [], // player has no monster data
      },
    });
    const tok = wrapper.find(".token");
    expect(tok.exists()).toBe(true);
    // Footprint 3 × cellPx 50 = 150 px.
    expect((tok.element as HTMLElement).style.width).toBe("150px");
    expect((tok.element as HTMLElement).style.height).toBe("150px");
  });

  it("falls back to monster size when footprint is absent (legacy combatant)", () => {
    // A combatant that predates the footprint bake should still render
    // correctly on the DM side via the monsters lookup.
    const legacy: RunCombatant = combatant("m-ogre-0", "ogre");
    // explicitly drop footprint so the fallback path is exercised
    delete (legacy as { footprint?: number }).footprint;
    const wrapper = mount(BattleMapTokenLayer, {
      props: {
        ...baseProps(),
        combatants: [legacy],
        // Ogre is large → 2×2 → 100 px at cellPx 50.
      },
    });
    const tok = wrapper.find(".token");
    expect((tok.element as HTMLElement).style.width).toBe("100px");
  });
});

describe("BattleMapTokenLayer: sizes beyond the monster table (#1125)", () => {
  const widthOf = (c: RunCombatant) => {
    const wrapper = mount(BattleMapTokenLayer, { props: { ...baseProps(), combatants: [c], monsters: [] } });
    return (wrapper.find(".token").element as HTMLElement).style.width;
  };
  const npc = (over: Partial<RunCombatant>): RunCombatant => ({ ...combatant("n-1-0", "mammoth"), monster_id: undefined, npc_id: "mammoth", ...over });

  // PHB 2024 "Creature Size": Huge is a 15 ft space, three squares on a side.
  it("a Huge NPC covers nine squares: three cells across", () => {
    expect(widthOf(npc({ size: "huge" }))).toBe("150px");
  });

  it("a Tiny token is drawn half a cell across", () => {
    expect(widthOf(npc({ size: "tiny" }))).toBe("25px");
  });

  it("a wild-shaped druid is drawn as the Large beast", () => {
    const druid = npc({ size: "medium", footprint: 1, wildshape: { monster_id: "bear", beast_name: "Brown Bear", beast_image_url: null, beast_hp: 34, beast_max_hp: 34, beast_ac: "11", beast_dex: 10, beast_size: "large" } });
    expect(widthOf(druid)).toBe("100px");
  });

  it("an override beats the beast form", () => {
    const druid = npc({ size: "medium", footprint: 1, size_override: "huge", wildshape: { monster_id: "bear", beast_name: "Brown Bear", beast_image_url: null, beast_hp: 34, beast_max_hp: 34, beast_ac: "11", beast_dex: 10, beast_size: "large" } });
    expect(widthOf(druid)).toBe("150px");
  });
});

describe("BattleMapTokenLayer: what a player is shown", () => {
  it("omits a hidden combatant from the player view and keeps it for the DM", async () => {
    const props = baseProps();
    const lurker = { ...props.combatants[0], instance_id: "lurker", reveal_state: "hidden" as const };
    const combatants = [lurker, props.combatants[2]];
    const player = mount(BattleMapTokenLayer, { props: { ...props, combatants, hideHidden: true } });
    expect(player.findAll(".token")).toHaveLength(1);
    expect(player.find(".token-name").text()).toBe("m-2-0");
    const dm = mount(BattleMapTokenLayer, { props: { ...props, combatants, hideHidden: false } });
    expect(dm.findAll(".token")).toHaveLength(2);
  });

  it("shows the DM an unseen combatant by name (the silhouette is player-only)", () => {
    const props = baseProps();
    const unseen = { ...props.combatants[0], reveal_state: "unseen" as const };
    const wrapper = mount(BattleMapTokenLayer, {
      props: { ...props, combatants: [unseen], silhouetteUnseen: false },
    });
    expect(wrapper.find(".token-name").text()).toBe("m-1-0");
  });

  it("tells the canvas to paint the silhouette for a player, and only for the unseen one", async () => {
    const props = baseProps();
    const unseen = { ...props.combatants[0], reveal_state: "unseen" as const };
    const seen = { ...props.combatants[2], reveal_state: "revealed" as const };
    mount(BattleMapTokenLayer, { props: { ...props, combatants: [unseen, seen], silhouetteUnseen: true } });
    await nextTick();
    await nextTick();
    const stateByName = new Map(
      drawTokenMock.mock.calls.map(([, entity, opts]) => [entity.name, opts?.revealState]),
    );
    expect(stateByName.get("m-1-0")).toBe("unseen");
    expect(stateByName.get("m-2-0")).toBe("revealed");
  });

  it("draws a wild-shaped druid as the beast, not as the character's mini or portrait", async () => {
    const druid: RunCombatant = {
      ...combatant("druid", "goblin"),
      type: "player",
      portrait_url: "druid.png",
      wildshape: {
        monster_id: "wolf",
        beast_name: "Wolf",
        beast_image_url: "wolf.png",
        beast_hp: 11,
        beast_max_hp: 11,
        beast_ac: "13",
        beast_dex: 10,
      },
    };
    mount(BattleMapTokenLayer, {
      props: { ...baseProps(), combatants: [druid], portraitOverrides: new Map([["druid", "mini.png"]]) },
    });
    await nextTick();
    await nextTick();
    expect(drawTokenMock.mock.calls[0][1].imageUrl).toBe("wolf.png");
  });

  it("draws the beast's live art when the form copied none (library beast, maintainer report)", async () => {
    beastArt.byId = new Map([["wolf", { image_url: "live-wolf.png" }]]);
    const druid: RunCombatant = {
      ...combatant("druid", "goblin"),
      type: "player",
      wildshape: { monster_id: "wolf", beast_name: "Wolf", beast_image_url: null, beast_hp: 11, beast_max_hp: 11, beast_ac: "13", beast_dex: 10 },
    };
    mount(BattleMapTokenLayer, { props: { ...baseProps(), combatants: [druid] } });
    await nextTick();
    await nextTick();
    beastArt.byId = new Map();
    expect(drawTokenMock.mock.calls[0][1].imageUrl).toBe("live-wolf.png");
  });
});

describe("BattleMapTokenLayer: dead monsters and dragging", () => {
  it("fades a monster at 0 HP but not one at 1 HP", () => {
    const props = baseProps();
    const down = { ...props.combatants[0], instance_id: "down", hp: 0 };
    const up = { ...props.combatants[1], instance_id: "up", hp: 1 };
    const wrapper = mount(BattleMapTokenLayer, { props: { ...props, combatants: [down, up] } });
    const [first, second] = wrapper.findAll(".token");
    expect(first.classes()).toContain("token-dead");
    expect(second.classes()).not.toContain("token-dead");
  });

  it("renders no tokens before the map has a scale", () => {
    const wrapper = mount(BattleMapTokenLayer, { props: { ...baseProps(), cellPx: 0 } });
    expect(wrapper.findAll(".token")).toHaveLength(0);
  });

  function pointer(type: string, init: { clientX: number; clientY: number }) {
    const ev = new MouseEvent(type, { ...init, bubbles: true, cancelable: true });
    Object.defineProperty(ev, "pointerId", { value: 1 });
    return ev;
  }

  async function dragFirstToken(props: Omit<ReturnType<typeof baseProps>, "draggableInstanceIds"> & { draggableInstanceIds: Set<string> | null }) {
    const onPositionChange = vi.fn();
    const wrapper = mount(BattleMapTokenLayer, {
      props: { ...props, combatants: [props.combatants[0]], onPositionChange },
      attachTo: document.body,
    });
    const el = wrapper.find(".token").element as HTMLElement;
    el.setPointerCapture = vi.fn();
    el.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 140, clientY: 70 }));
    window.dispatchEvent(pointer("pointerup", { clientX: 140, clientY: 70 }));
    await nextTick();
    wrapper.unmount();
    return onPositionChange;
  }

  it("drops a dragged token on the nearest cell and reports it", async () => {
    // Moved 130px right, 60px down from cell (0,0) at 50px a cell:
    // 130/50 = 2.6 rounds to column 3, 60/50 = 1.2 rounds to row 1.
    const spy = await dragFirstToken({ ...baseProps(), draggableInstanceIds: null });
    expect(spy).toHaveBeenCalledWith("m-1-0", { x: 3, y: 1 });
  });

  it("lets a player drag only their own token", async () => {
    const mine = await dragFirstToken({ ...baseProps(), draggableInstanceIds: new Set(["m-1-0"]) });
    expect(mine).toHaveBeenCalledTimes(1);
    const theirs = await dragFirstToken({ ...baseProps(), draggableInstanceIds: new Set(["someone-else"]) });
    expect(theirs).not.toHaveBeenCalled();
  });
});

describe("BattleMapTokenLayer: selecting and previewing a move (#1125)", () => {
  function pointer(type: string, init: { clientX: number; clientY: number; shiftKey?: boolean }) {
    const ev = new MouseEvent(type, { ...init, bubbles: true, cancelable: true });
    Object.defineProperty(ev, "pointerId", { value: 1 });
    return ev;
  }

  function mountOne(extra: Record<string, unknown> = {}) {
    const props = baseProps();
    const spies = { onPositionChange: vi.fn(), onSelect: vi.fn(), onDragPreview: vi.fn() };
    const wrapper = mount(BattleMapTokenLayer, {
      props: { ...props, combatants: [props.combatants[0]], ...spies, ...extra },
      attachTo: document.body,
    });
    const el = wrapper.find(".token").element as HTMLElement;
    el.setPointerCapture = vi.fn();
    return { wrapper, el, ...spies };
  }

  it("a click that does not travel selects the token and moves nothing", () => {
    const { wrapper, el, onSelect, onPositionChange } = mountOne();
    el.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(pointer("pointerup", { clientX: 11, clientY: 10 }));
    expect(onSelect).toHaveBeenCalledWith("m-1-0", false);
    expect(onPositionChange).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("Shift-clicking a token asks to add it to the selection instead of replacing it", () => {
    const { wrapper, el, onSelect } = mountOne({ selectedInstanceIds: new Set(["other"]) });
    el.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 10, shiftKey: true }));
    window.dispatchEvent(pointer("pointerup", { clientX: 10, clientY: 10 }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("m-1-0", true);
    wrapper.unmount();
  });

  it("picking up a token outside the selection selects it, but one already in the selection is dragged as it stands", () => {
    const outside = mountOne();
    outside.el.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 10 }));
    expect(outside.onSelect).toHaveBeenCalledWith("m-1-0", false);
    window.dispatchEvent(pointer("pointerup", { clientX: 140, clientY: 70 }));
    outside.wrapper.unmount();

    const inside = mountOne({ selectedInstanceIds: new Set(["m-1-0", "friend"]) });
    inside.el.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 10 }));
    expect(inside.onSelect).not.toHaveBeenCalled();
    window.dispatchEvent(pointer("pointerup", { clientX: 140, clientY: 70 }));
    inside.wrapper.unmount();
  });

  it("reports the square a drag would land on as it moves, then clears it when the token is dropped", () => {
    const { wrapper, el, onDragPreview } = mountOne();
    el.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 140, clientY: 70 }));
    expect(onDragPreview).toHaveBeenLastCalledWith("m-1-0", { x: 3, y: 1 });
    window.dispatchEvent(pointer("pointermove", { clientX: 142, clientY: 71 }));
    expect(onDragPreview).toHaveBeenCalledTimes(1);
    window.dispatchEvent(pointer("pointerup", { clientX: 142, clientY: 71 }));
    expect(onDragPreview).toHaveBeenLastCalledWith("m-1-0", null);
    wrapper.unmount();
  });

  it("a wobble of a pixel or two while pressing is not a drag, so no preview is drawn", () => {
    const { wrapper, el, onDragPreview } = mountOne();
    el.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 12, clientY: 11 }));
    expect(onDragPreview).not.toHaveBeenCalled();
    window.dispatchEvent(pointer("pointerup", { clientX: 12, clientY: 11 }));
    wrapper.unmount();
  });

  it("a token that cannot be dragged (a follower window) selects nothing", () => {
    const { wrapper, el, onSelect } = mountOne({ draggableInstanceIds: new Set<string>() });
    el.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(pointer("pointerup", { clientX: 10, clientY: 10 }));
    expect(onSelect).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("rings the selected tokens and no others", () => {
    const props = baseProps();
    const wrapper = mount(BattleMapTokenLayer, { props: { ...props, selectedInstanceIds: new Set([props.combatants[1].instance_id]) } });
    const tokens = wrapper.findAll(".token");
    expect(tokens[0].classes()).not.toContain("token-selected");
    expect(tokens[1].classes()).toContain("token-selected");
  });
});

describe("BattleMapTokenLayer and the Hide action", () => {
  const hiding = (id: string, over: Partial<RunCombatant> = {}): RunCombatant => ({ ...combatant(id, "goblin"), conditions: [{ name: "Hidden", stealth: 17 }], ...over });

  // Bug caught: a creature that took the Hide action still drawn on the players' map.
  it("on a player's map leaves out a monster holding Hidden, keeps a hiding party member and a plain monster", async () => {
    const wrapper = mount(BattleMapTokenLayer, {
      props: { ...baseProps(), hideHidden: true, combatants: [hiding("lurker"), hiding("pc", { type: "player" }), combatant("orc", "ogre")] },
    });
    await nextTick();
    expect(wrapper.findAll(".token").map((t) => t.attributes("aria-label"))).toEqual(["pc", "orc"]);
  });

  // Bug caught: the DM losing the creature entirely, or having no sign that it is hiding.
  it("on the DM's map keeps the hiding token and marks it with its Stealth total", async () => {
    const wrapper = mount(BattleMapTokenLayer, { props: { ...baseProps(), combatants: [hiding("lurker"), combatant("orc", "ogre")] } });
    await nextTick();
    expect(wrapper.findAll(".token")).toHaveLength(2);
    const marks = wrapper.findAll(".token-hidden-mark");
    expect(marks).toHaveLength(1);
    expect(marks[0].attributes("title")).toBe("Hidden (Stealth 17)");
  });

  it("marks a Hidden put on by hand with no total just as Hidden", async () => {
    const wrapper = mount(BattleMapTokenLayer, { props: { ...baseProps(), combatants: [hiding("lurker", { conditions: [{ name: "Hidden" }] })] } });
    await nextTick();
    expect(wrapper.get(".token-hidden-mark").attributes("title")).toBe("Hidden");
  });
});

describe("BattleMapTokenLayer and Hide AI art (#1178)", () => {
  const AI = "https://cdn.test/npc-portraits/u/ai.webp";
  const HUMAN = "https://cdn.test/npc-portraits/u/drawn.webp";
  const { setHideAiArt } = useHideAiArt();
  beforeEach(() => forgetAiArtAnswers());
  afterEach(() => setHideAiArt(false));

  function lastImageUrl(): string | null {
    const last = drawTokenMock.mock.calls.at(-1);
    return last ? (last[1] as unknown as { imageUrl: string | null }).imageUrl : null;
  }

  // Bug caught: an AI portrait drawn on the token, or drawn for a frame before its answer lands.
  it("draws the no-picture token for an AI portrait and keeps a human one", async () => {
    setHideAiArt(true);
    const props = baseProps();
    mount(BattleMapTokenLayer, { props: { ...props, combatants: [{ ...props.combatants[0], portrait_url: AI }] } });
    await nextTick();
    await flushPromises();
    await nextTick();
    expect(drawTokenMock.mock.calls.every((c) => (c[1] as unknown as { imageUrl: string | null }).imageUrl === null)).toBe(true);
    drawTokenMock.mockClear();
    mount(BattleMapTokenLayer, { props: { ...props, combatants: [{ ...props.combatants[1], portrait_url: HUMAN }] } });
    await nextTick();
    await flushPromises();
    await nextTick();
    await nextTick();
    expect(lastImageUrl()).toBe(HUMAN);
  });
});

describe("BattleMapTokenLayer: sliding to a new square (#1437)", () => {
  const travelMock = vi.mocked(travel);
  beforeEach(() => travelMock.mockClear());

  function mountOne(extra: Record<string, unknown> = {}) {
    const props = baseProps();
    const c = { ...props.combatants[0], position: { x: 2, y: 2 } };
    const wrapper = mount(BattleMapTokenLayer, { props: { ...props, combatants: [c], ...extra }, attachTo: document.body });
    return { wrapper, c };
  }
  const movedTo = (c: RunCombatant, x: number, y: number) => ({ ...c, position: { x, y } });

  it("slides a token whose square changed, in from where it stood", async () => {
    const { wrapper, c } = mountOne();
    await wrapper.setProps({ combatants: [movedTo(c, 4, 2)] });
    await nextTick();
    expect(travelMock).toHaveBeenCalledTimes(1);
    expect(travelMock.mock.calls[0][1]).toEqual([{ x: -100, y: 0 }]);
    wrapper.unmount();
  });

  // Fails if the watch keys on pixels: zooming moves every token's left/top without anyone having moved.
  it("slides a token whose own drop was turned down and moved afterwards", async () => {
    const one = { ...combatant("a", "m1"), position: { x: 0, y: 0 } };
    const wrapper = mount(BattleMapTokenLayer, {
      props: { ...baseProps(), combatants: [one], onPositionChange: () => false },
      attachTo: document.body,
    });
    const token = wrapper.get(".token").element as HTMLElement;
    token.setPointerCapture = () => {};
    token.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, clientX: 0, clientY: 0, bubbles: true }));
    window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 100, clientY: 0 }));
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 100, clientY: 0 }));
    await wrapper.setProps({ combatants: [{ ...one, position: { x: 2, y: 0 } }] });
    await flushPromises();
    expect(travelMock).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("does not slide when only the zoom changes", async () => {
    const { wrapper } = mountOne();
    await wrapper.setProps({ cellPx: 80 });
    await nextTick();
    expect(travelMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("does not slide a token the user is dragging, nor the one they just dropped", async () => {
    const onPositionChange = vi.fn();
    const { wrapper, c } = mountOne({ onPositionChange });
    const el = wrapper.find(".token").element as HTMLElement;
    el.setPointerCapture = vi.fn();
    const ev = (type: string, clientX: number, clientY: number) => {
      const e = new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true });
      Object.defineProperty(e, "pointerId", { value: 1 });
      return e;
    };
    el.dispatchEvent(ev("pointerdown", 0, 0));
    window.dispatchEvent(ev("pointermove", 100, 0));
    window.dispatchEvent(ev("pointerup", 100, 0));
    expect(onPositionChange).toHaveBeenCalled();
    await wrapper.setProps({ combatants: [movedTo(c, 4, 2)] });
    await nextTick();
    expect(travelMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("does not slide a token that has just appeared", async () => {
    const { wrapper, c } = mountOne();
    const props = baseProps();
    await wrapper.setProps({ combatants: [c, { ...props.combatants[1], position: { x: 5, y: 5 } }] });
    await nextTick();
    expect(travelMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("follows the walk when it ends on the square the token moved to", async () => {
    const walk = [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 3 }];
    const { wrapper, c } = mountOne({ walks: new Map([["m-1-0", walk]]) });
    await wrapper.setProps({ combatants: [movedTo(c, 3, 3)] });
    await nextTick();
    expect(travelMock.mock.calls[0][1]).toEqual([
      { x: -50, y: -50 },
      { x: 0, y: -50 },
      { x: 0, y: 0 },
    ]);
    wrapper.unmount();
  });

  // Fails if a stale walk (an earlier move's) is trusted: the token would slide along a path it never took.
  it("ignores a walk that ends somewhere else and slides straight", async () => {
    const walk = [{ x: 2, y: 2 }, { x: 2, y: 3 }];
    const { wrapper, c } = mountOne({ walks: new Map([["m-1-0", walk]]) });
    await wrapper.setProps({ combatants: [movedTo(c, 4, 2)] });
    await nextTick();
    expect(travelMock.mock.calls[0][1]).toEqual([{ x: -100, y: 0 }]);
    wrapper.unmount();
  });

  it("reports the slide's end once it settles", async () => {
    const onSlideEnd = vi.fn();
    const { wrapper, c } = mountOne({ onSlideEnd });
    await wrapper.setProps({ combatants: [movedTo(c, 4, 2)] });
    await flushPromises();
    expect(onSlideEnd).toHaveBeenCalledWith("m-1-0");
    wrapper.unmount();
  });
});
