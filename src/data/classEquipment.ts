import type { RulesetKey } from "@/types/ruleset.types";
import type { GearGrant } from "@/types/background.types";

/** Shared gear has one reference. Edition-specific gear names both records explicitly. */
interface EquipmentEntry {
  library_item_id: string | Record<RulesetKey, string>;
  quantity?: number;
}

export function classGear(entry: EquipmentEntry, ruleset: RulesetKey): GearGrant {
  const id = entry.library_item_id;
  return { library_item_id: typeof id === "string" ? id : id[ruleset], quantity: entry.quantity ?? 1 };
}

export interface EquipmentBundle {
  label: string;
  items: EquipmentEntry[];
}

export interface ClassEquipmentPack {
  a: EquipmentBundle;
  b: EquipmentBundle;
}

export const CLASS_EQUIPMENT: Record<string, ClassEquipmentPack> = {
  Barbarian: {
    a: {
      label: "Greataxe + Handaxes",
      items: [
        { library_item_id: { "2014": "srd_srd_greataxe", "2024": "srd_srd_2024_greataxe" } },
        { library_item_id: { "2014": "srd_srd_handaxe", "2024": "srd_srd_2024_handaxe" }, quantity: 2 },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: { "2014": "srd_srd_javelin", "2024": "srd_srd_2024_javelin" }, quantity: 4 },
      ],
    },
    b: {
      label: "Longsword + Handaxes",
      items: [
        { library_item_id: { "2014": "srd_srd_longsword", "2024": "srd_srd_2024_longsword" } },
        { library_item_id: { "2014": "srd_srd_handaxe", "2024": "srd_srd_2024_handaxe" }, quantity: 2 },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: { "2014": "srd_srd_javelin", "2024": "srd_srd_2024_javelin" }, quantity: 4 },
      ],
    },
  },

  Bard: {
    a: {
      label: "Rapier + Diplomat's Pack",
      items: [
        { library_item_id: { "2014": "srd_srd_rapier", "2024": "srd_srd_2024_rapier" } },
        { library_item_id: "srd_grimoire_bundled_diplomat_s_pack" },
        { library_item_id: "srd_grimoire_bundled_lute" },
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" } },
      ],
    },
    b: {
      label: "Longsword + Entertainer's Pack",
      items: [
        { library_item_id: { "2014": "srd_srd_longsword", "2024": "srd_srd_2024_longsword" } },
        { library_item_id: "srd_grimoire_bundled_entertainer_s_pack" },
        { library_item_id: "srd_grimoire_bundled_lute" },
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" } },
      ],
    },
  },

  Cleric: {
    a: {
      label: "Mace + Scale Mail",
      items: [
        { library_item_id: { "2014": "srd_srd_mace", "2024": "srd_srd_2024_mace" } },
        { library_item_id: { "2014": "srd_srd_scale_mail", "2024": "srd_srd_2024_scale_mail" } },
        { library_item_id: { "2014": "srd_srd_crossbow_light", "2024": "srd_srd_2024_light_crossbow" } },
        { library_item_id: "srd_grimoire_bundled_crossbow_bolts_20" },
        { library_item_id: "srd_grimoire_bundled_priest_s_pack" },
        { library_item_id: { "2014": "srd_grimoire_bundled_shield", "2024": "srd_srd_2024_shield" } },
        { library_item_id: "srd_grimoire_bundled_holy_symbol" },
      ],
    },
    b: {
      label: "Warhammer + Chain Mail",
      items: [
        { library_item_id: { "2014": "srd_srd_warhammer", "2024": "srd_srd_2024_warhammer" } },
        { library_item_id: { "2014": "srd_srd_chain_mail", "2024": "srd_srd_2024_chain_mail" } },
        { library_item_id: { "2014": "srd_srd_crossbow_light", "2024": "srd_srd_2024_light_crossbow" } },
        { library_item_id: "srd_grimoire_bundled_crossbow_bolts_20" },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: { "2014": "srd_grimoire_bundled_shield", "2024": "srd_srd_2024_shield" } },
        { library_item_id: "srd_grimoire_bundled_holy_symbol" },
      ],
    },
  },

  Druid: {
    a: {
      label: "Shield + Scimitar",
      items: [
        { library_item_id: { "2014": "srd_grimoire_bundled_shield", "2024": "srd_srd_2024_shield" } },
        { library_item_id: { "2014": "srd_srd_scimitar", "2024": "srd_srd_2024_scimitar" } },
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: "srd_grimoire_bundled_druidic_focus" },
      ],
    },
    b: {
      label: "Shield + Quarterstaff",
      items: [
        { library_item_id: { "2014": "srd_grimoire_bundled_shield", "2024": "srd_srd_2024_shield" } },
        { library_item_id: { "2014": "srd_srd_quarterstaff", "2024": "srd_srd_2024_quarterstaff" } },
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: "srd_grimoire_bundled_druidic_focus" },
      ],
    },
  },

  Fighter: {
    a: {
      label: "Chain Mail + Longsword & Shield",
      items: [
        { library_item_id: { "2014": "srd_srd_chain_mail", "2024": "srd_srd_2024_chain_mail" } },
        { library_item_id: { "2014": "srd_srd_longsword", "2024": "srd_srd_2024_longsword" } },
        { library_item_id: { "2014": "srd_grimoire_bundled_shield", "2024": "srd_srd_2024_shield" } },
        { library_item_id: { "2014": "srd_srd_crossbow_light", "2024": "srd_srd_2024_light_crossbow" } },
        { library_item_id: "srd_grimoire_bundled_crossbow_bolts_20" },
        { library_item_id: "srd_grimoire_bundled_dungeoneer_s_pack" },
      ],
    },
    b: {
      label: "Leather Armor + Longbow",
      items: [
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: { "2014": "srd_srd_longbow", "2024": "srd_srd_2024_longbow" } },
        { library_item_id: "srd_grimoire_bundled_arrows_20" },
        { library_item_id: { "2014": "srd_srd_handaxe", "2024": "srd_srd_2024_handaxe" }, quantity: 2 },
        { library_item_id: { "2014": "srd_srd_crossbow_light", "2024": "srd_srd_2024_light_crossbow" } },
        { library_item_id: "srd_grimoire_bundled_crossbow_bolts_20" },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
      ],
    },
  },

  Monk: {
    a: {
      label: "Shortsword + Dungeoneer's Pack",
      items: [
        { library_item_id: { "2014": "srd_srd_shortsword", "2024": "srd_srd_2024_shortsword" } },
        { library_item_id: "srd_grimoire_bundled_dungeoneer_s_pack" },
        { library_item_id: { "2014": "srd_srd_dart", "2024": "srd_srd_2024_dart" }, quantity: 10 },
      ],
    },
    b: {
      label: "Quarterstaff + Explorer's Pack",
      items: [
        { library_item_id: { "2014": "srd_srd_quarterstaff", "2024": "srd_srd_2024_quarterstaff" } },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: { "2014": "srd_srd_dart", "2024": "srd_srd_2024_dart" }, quantity: 10 },
      ],
    },
  },

  Paladin: {
    a: {
      label: "Longsword & Shield",
      items: [
        { library_item_id: { "2014": "srd_srd_longsword", "2024": "srd_srd_2024_longsword" } },
        { library_item_id: { "2014": "srd_grimoire_bundled_shield", "2024": "srd_srd_2024_shield" } },
        { library_item_id: { "2014": "srd_srd_javelin", "2024": "srd_srd_2024_javelin" }, quantity: 5 },
        { library_item_id: "srd_grimoire_bundled_priest_s_pack" },
        { library_item_id: { "2014": "srd_srd_chain_mail", "2024": "srd_srd_2024_chain_mail" } },
        { library_item_id: "srd_grimoire_bundled_holy_symbol" },
      ],
    },
    b: {
      label: "Two Longswords",
      items: [
        { library_item_id: { "2014": "srd_srd_longsword", "2024": "srd_srd_2024_longsword" }, quantity: 2 },
        { library_item_id: { "2014": "srd_srd_javelin", "2024": "srd_srd_2024_javelin" }, quantity: 5 },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: { "2014": "srd_srd_chain_mail", "2024": "srd_srd_2024_chain_mail" } },
        { library_item_id: "srd_grimoire_bundled_holy_symbol" },
      ],
    },
  },

  Ranger: {
    a: {
      label: "Scale Mail + Two Shortswords",
      items: [
        { library_item_id: { "2014": "srd_srd_scale_mail", "2024": "srd_srd_2024_scale_mail" } },
        { library_item_id: { "2014": "srd_srd_shortsword", "2024": "srd_srd_2024_shortsword" }, quantity: 2 },
        { library_item_id: "srd_grimoire_bundled_dungeoneer_s_pack" },
        { library_item_id: { "2014": "srd_srd_longbow", "2024": "srd_srd_2024_longbow" } },
        { library_item_id: "srd_grimoire_bundled_arrows_20" },
      ],
    },
    b: {
      label: "Leather Armor + Two Shortswords",
      items: [
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: { "2014": "srd_srd_shortsword", "2024": "srd_srd_2024_shortsword" }, quantity: 2 },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: { "2014": "srd_srd_longbow", "2024": "srd_srd_2024_longbow" } },
        { library_item_id: "srd_grimoire_bundled_arrows_20" },
      ],
    },
  },

  Rogue: {
    a: {
      label: "Rapier + Shortbow",
      items: [
        { library_item_id: { "2014": "srd_srd_rapier", "2024": "srd_srd_2024_rapier" } },
        { library_item_id: { "2014": "srd_srd_shortbow", "2024": "srd_srd_2024_shortbow" } },
        { library_item_id: "srd_grimoire_bundled_arrows_20" },
        { library_item_id: "srd_grimoire_bundled_burglar_s_pack" },
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" }, quantity: 2 },
        { library_item_id: "srd_grimoire_bundled_thieves_tools" },
      ],
    },
    b: {
      label: "Shortsword + Shortbow",
      items: [
        { library_item_id: { "2014": "srd_srd_shortsword", "2024": "srd_srd_2024_shortsword" } },
        { library_item_id: { "2014": "srd_srd_shortbow", "2024": "srd_srd_2024_shortbow" } },
        { library_item_id: "srd_grimoire_bundled_arrows_20" },
        { library_item_id: "srd_grimoire_bundled_dungeoneer_s_pack" },
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" }, quantity: 2 },
        { library_item_id: "srd_grimoire_bundled_thieves_tools" },
      ],
    },
  },

  Sorcerer: {
    a: {
      label: "Light Crossbow + Component Pouch",
      items: [
        { library_item_id: { "2014": "srd_srd_crossbow_light", "2024": "srd_srd_2024_light_crossbow" } },
        { library_item_id: "srd_grimoire_bundled_crossbow_bolts_20" },
        { library_item_id: "srd_grimoire_bundled_component_pouch" },
        { library_item_id: "srd_grimoire_bundled_dungeoneer_s_pack" },
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" }, quantity: 2 },
      ],
    },
    b: {
      label: "Quarterstaff + Component Pouch",
      items: [
        { library_item_id: { "2014": "srd_srd_quarterstaff", "2024": "srd_srd_2024_quarterstaff" } },
        { library_item_id: "srd_grimoire_bundled_component_pouch" },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" }, quantity: 2 },
      ],
    },
  },

  Warlock: {
    a: {
      label: "Light Crossbow + Scholar's Pack",
      items: [
        { library_item_id: { "2014": "srd_srd_crossbow_light", "2024": "srd_srd_2024_light_crossbow" } },
        { library_item_id: "srd_grimoire_bundled_crossbow_bolts_20" },
        { library_item_id: "srd_grimoire_bundled_component_pouch" },
        { library_item_id: "srd_grimoire_bundled_scholar_s_pack" },
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" }, quantity: 2 },
      ],
    },
    b: {
      label: "Quarterstaff + Dungeoneer's Pack",
      items: [
        { library_item_id: { "2014": "srd_srd_quarterstaff", "2024": "srd_srd_2024_quarterstaff" } },
        { library_item_id: "srd_grimoire_bundled_component_pouch" },
        { library_item_id: "srd_grimoire_bundled_dungeoneer_s_pack" },
        { library_item_id: { "2014": "srd_srd_leather", "2024": "srd_srd_2024_leather_armor" } },
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" }, quantity: 2 },
      ],
    },
  },

  Wizard: {
    a: {
      label: "Quarterstaff + Scholar's Pack",
      items: [
        { library_item_id: { "2014": "srd_srd_quarterstaff", "2024": "srd_srd_2024_quarterstaff" } },
        { library_item_id: "srd_grimoire_bundled_component_pouch" },
        { library_item_id: "srd_grimoire_bundled_scholar_s_pack" },
        { library_item_id: "srd_grimoire_bundled_spellbook" },
      ],
    },
    b: {
      label: "Dagger + Explorer's Pack",
      items: [
        { library_item_id: { "2014": "srd_srd_dagger", "2024": "srd_srd_2024_dagger" } },
        { library_item_id: "srd_grimoire_bundled_component_pouch" },
        { library_item_id: "srd_grimoire_bundled_explorer_s_pack" },
        { library_item_id: "srd_grimoire_bundled_spellbook" },
      ],
    },
  },
};
