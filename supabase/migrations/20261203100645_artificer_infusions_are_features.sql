-- #1296 wave 3: each Artificer infusion is one class_features row, and class_option_texts goes.
--
-- An infusion used to live in three places: its name and level gate in src/data/artificerInfusions.ts, its text per
-- campaign in class_option_texts (typed in by each table from its own book), and that typing itself. Now it is one
-- official row in Grimoire Classes (`grimoire-system`, the Artificer's own book), with our own text and
-- `mechanics.option_of = { set: 'artificer_infusion', min_level }`. Infuse Item's choice lists those rows (and a DM's
-- own row with `option_of`, a homebrew infusion), and a character stores the ids it picked, as it does for feats.
--
-- One fact, one place:
--   Where does it live today? Names and levels in code, text in class_option_texts. Both go in this change (the code
--     list in the same commit), so each infusion is stored once.
--   Why no existing table? An infusion is a feature a class offers, so it is a class_features row; no table is added.
--   What does it replace? class_option_texts, dropped below with its rows: 164 rows in 7 campaigns on 3 Dec 2026,
--     162 written by the DM. They are not moved anywhere (issue #1296, decision 2): beside the official row they would
--     be a second description of the same infusion. DMs are told in an announcement (src/lib/announcements.ts).
--
-- Stored picks move from names to row ids: class_choices.infusions_known (3 characters) and active_infusions
-- ({ name } becomes { feature_id }, 1 character). No level_grants record held an infusion pick. A stored name with no
-- row stops the migration rather than being dropped.
--
-- Generated part: scripts/grimoire-classes/infusions.ts writes the insert; regenerate rather than edit it.

insert into public.class_features
  (name, kind, ruleset, conceptual_key, source, source_document_key, source_record_key, mechanics, description, tags, provenance)
select v.name, 'feature', '2014', v.conceptual_key, 'grimoire-system', 'grimoire-system', v.source_record_key, v.mechanics, v.description,
       array['artificer', 'infusion'], jsonb_build_object('document', jsonb_build_object('key', 'grimoire-system', 'publisher', jsonb_build_object('name', 'Dungeon Grimoire')))
  from (values
  ('Armor of Magical Strength', 'infusion_armor_of_magical_strength', 'grimoire-system_infusion_armor_of_magical_strength_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the slight or the bookish who still have to haul, climb and keep their footing in a brawl."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Muscle on demand: the attuned wearer can spend a charge to add their Intelligence modifier to a Strength check or Strength saving throw."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Staying upright: when something would knock the wearer prone, they can spend a charge as a reaction and stay on their feet."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Charges: 6, and the armor gets 1d6 of them back each dawn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a suit of armor. Needs attunement."}]}]}]}]}'),
  ('Enhanced Arcane Focus', 'infusion_enhanced_arcane_focus', 'grimoire-system_infusion_enhanced_arcane_focus_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the caster who wants each bolt to land, cover or no cover."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Spell attacks made through it gain +1 to hit, rising to +2 when you reach 10th level as an artificer."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Those spell attacks also ignore half cover."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a rod, a staff or a wand. Needs attunement."}]}]}]}]}'),
  ('Enhanced Defense', 'infusion_enhanced_defense', 'grimoire-system_infusion_enhanced_defense_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For whoever stands at the front of the line and takes the blows meant for everyone else."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Whoever wears the armor or carries the shield gets +1 Armor Class, and +2 once you are a 10th-level artificer."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a suit of armor or a shield."}]}]}]}]}'),
  ('Enhanced Weapon', 'infusion_enhanced_weapon', 'grimoire-system_infusion_enhanced_weapon_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the friend who fights with an ordinary blade and deserves a better one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Attack and damage rolls with it get +1, and +2 once you are a 10th-level artificer."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a simple or martial weapon."}]}]}]}]}'),
  ('Homunculus Servant', 'infusion_homunculus_servant', 'grimoire-system_infusion_homunculus_servant_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the tinkerer who wants an extra pair of hands, and a small one that flies."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You build a tiny construct around the infused gem. It is friendly to you and your companions, obeys you, and keeps going until it drops to 0 hit points or you make another."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"In a fight it rolls no initiative of its own: it acts right after you. Left alone it only Dodges; spend a bonus action and it does what you tell it, including a ranged spell attack that uses your spell attack bonus and deals 1d4 + your proficiency bonus force damage."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Your reach through it: when you cast a spell with a range of touch, it can deliver the spell as a reaction if it is within 120 feet of you."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Its numbers: Armor Class 13, a flying speed of 30 feet, and hit points equal to 1 + your Intelligence modifier + your artificer level."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a gem or crystal worth at least 100 gp."}]}]}]}]}'),
  ('Mind Sharpener', 'infusion_mind_sharpener', 'grimoire-system_infusion_mind_sharpener_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the spellcaster who keeps losing hold of a spell the moment someone lands a hit."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"When the wearer fails a Constitution saving throw to keep their concentration, they can spend a charge as a reaction to succeed instead."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Charges: 4, and it gets 1d4 of them back each dawn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a suit of armor or a set of robes."}]}]}]}]}'),
  ('Repeating Shot', 'infusion_repeating_shot', 'grimoire-system_infusion_repeating_shot_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the archer who never wants to stop and reload, or reach for an empty quiver."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Ranged attacks with it get +1 to attack and damage rolls."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"It ignores the loading property, and with nothing loaded it makes its own magic ammunition as it fires. A shot it made vanishes as soon as it hits or misses."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a simple or martial weapon with the ammunition property. Needs attunement."}]}]}]}]}'),
  ('Returning Weapon', 'infusion_returning_weapon', 'grimoire-system_infusion_returning_weapon_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the thrower who hates walking across the battlefield to pick their weapon back up."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Attack and damage rolls with it get +1."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Thrown, it flies back into the thrower''s hand as soon as the attack is over."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a simple or martial weapon with the thrown property."}]}]}]}]}'),
  ('Many-Handed Pouch', 'infusion_many_handed_pouch', 'grimoire-system_infusion_many_handed_pouch_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For a party that splits up but still needs to pass each other the healing potion."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Every infused pouch opens onto the same hidden space, which holds as much as one pouch would. Anything put into one can be taken out of any other."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"A pouch works only while it is within 100 miles of another of the set; further away it is empty and takes nothing in."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"If the infusion ends, everything in the shared space falls into one of the pouches, picked at random."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on two to five pouches at once."}]}]}]}]}'),
  ('Boots of the Winding Path', 'infusion_boots_of_the_winding_path', 'grimoire-system_infusion_boots_of_the_winding_path_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the skirmisher who likes to step back out of a bad position as easily as they stepped in."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"As a bonus action the wearer teleports up to 15 feet, to an unoccupied space they can see that they already stood in earlier this turn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a pair of boots. Needs attunement."}]}]}]}]}'),
  ('Radiant Weapon', 'infusion_radiant_weapon', 'grimoire-system_infusion_radiant_weapon_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the frontliner who wants to light the way and dazzle whatever answers back."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Attack and damage rolls with it get +1."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Lantern: as a bonus action the wielder makes it shed bright light for 30 feet and dim light for 30 feet beyond, or puts it out."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Glare: when a creature hits the wielder with an attack, the wielder can spend a charge as a reaction. The attacker makes a Constitution saving throw against your spell save DC or is blinded until the end of its next turn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Charges: 4, and it gets 1d4 of them back each dawn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a simple or martial weapon. Needs attunement."}]}]}]}]}'),
  ('Repulsion Shield', 'infusion_repulsion_shield', 'grimoire-system_infusion_repulsion_shield_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the defender who answers a blow by sending the attacker flying."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Whoever carries it gets +1 Armor Class."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"When a melee attack hits them, they can spend a charge as a reaction to push the attacker up to 15 feet away."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Charges: 4, and it gets 1d4 of them back each dawn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a shield. Needs attunement."}]}]}]}]}'),
  ('Resistant Armor', 'infusion_resistant_armor', 'grimoire-system_infusion_resistant_armor_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the party that knows what is waiting for them: the dragon''s breath, the lich''s touch, the storm."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The wearer has resistance to one damage type, chosen when you infuse the armor: acid, cold, fire, force, lightning, necrotic, poison, psychic, radiant or thunder."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a suit of armor. Needs attunement."}]}]}]}]}'),
  ('Spell-Refueling Ring', 'infusion_spell_refueling_ring', 'grimoire-system_infusion_spell_refueling_ring_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the caster who always runs dry one spell too early."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Once a day, as an action, the wearer gets back one spent spell slot of 3rd level or lower. The ring is ready again at dawn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a ring. Needs attunement."}]}]}]}]}'),
  ('Helm of Awareness', 'infusion_helm_of_awareness', 'grimoire-system_infusion_helm_of_awareness_2014', '{"option_of":{"set":"artificer_infusion","min_level":10}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the lookout who is never the one caught napping."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The wearer has advantage on initiative rolls."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Nothing surprises them while they are not incapacitated."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a helmet. Needs attunement."}]}]}]}]}'),
  ('Arcane Propulsion Armor', 'infusion_arcane_propulsion_armor', 'grimoire-system_infusion_arcane_propulsion_armor_2014', '{"option_of":{"set":"artificer_infusion","min_level":14}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the fighter who wants their armor to hit back, and the adventurer missing a limb who wants it back."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Its gauntlets are magic melee weapons the wearer is proficient with and can use only with an empty hand. Each deals 1d8 force damage on a hit, can be thrown (range 20/60 feet) and flies back to its place after the throw."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Speed: the wearer''s walking speed rises by 5 feet."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Fitted for good: the armor cannot be taken off against the wearer''s will, and it stands in for any missing hand, arm, foot or leg."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Goes on a suit of armor. Needs attunement."}]}]}]}]}'),
  ('Replicate Magic Item: Alchemy Jug', 'infusion_replicate_alchemy_jug', 'grimoire-system_infusion_replicate_alchemy_jug_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Alchemy Jug, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Bag of Holding', 'infusion_replicate_bag_of_holding', 'grimoire-system_infusion_replicate_bag_of_holding_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Bag of Holding, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Goggles of Night', 'infusion_replicate_goggles_of_night', 'grimoire-system_infusion_replicate_goggles_of_night_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Goggles of Night, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Rope of Climbing', 'infusion_replicate_rope_of_climbing', 'grimoire-system_infusion_replicate_rope_of_climbing_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Rope of Climbing, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Sending Stones', 'infusion_replicate_sending_stones', 'grimoire-system_infusion_replicate_sending_stones_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Sending Stones, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Wand of Magic Detection', 'infusion_replicate_wand_of_magic_detection', 'grimoire-system_infusion_replicate_wand_of_magic_detection_2014', '{"option_of":{"set":"artificer_infusion","min_level":2}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Wand of Magic Detection, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Boots of Elvenkind', 'infusion_replicate_boots_of_elvenkind', 'grimoire-system_infusion_replicate_boots_of_elvenkind_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Boots of Elvenkind, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Cloak of Elvenkind', 'infusion_replicate_cloak_of_elvenkind', 'grimoire-system_infusion_replicate_cloak_of_elvenkind_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Cloak of Elvenkind, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Gloves of Thievery', 'infusion_replicate_gloves_of_thievery', 'grimoire-system_infusion_replicate_gloves_of_thievery_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Gloves of Thievery, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Helm of Comprehending Languages', 'infusion_replicate_helm_of_comprehending_languages', 'grimoire-system_infusion_replicate_helm_of_comprehending_languages_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Helm of Comprehending Languages, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Lantern of Revealing', 'infusion_replicate_lantern_of_revealing', 'grimoire-system_infusion_replicate_lantern_of_revealing_2014', '{"option_of":{"set":"artificer_infusion","min_level":6}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Lantern of Revealing, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}'),
  ('Replicate Magic Item: Cloak of Protection', 'infusion_replicate_cloak_of_protection', 'grimoire-system_infusion_replicate_cloak_of_protection_2014', '{"option_of":{"set":"artificer_infusion","min_level":10}}'::jsonb, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"For the artificer who would rather build a well-known wonder than wait to stumble on one."}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You can make a Cloak of Protection, and it works exactly as the magic item of that name does, attunement included if that item needs it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each item you can replicate is a separate infusion to learn."}]}]}]}]}')
  ) as v(name, conceptual_key, source_record_key, mechanics, description)
 where not exists (select 1 from public.class_features f
                    where f.user_id is null and f.source_document_key = 'grimoire-system' and f.source_record_key = v.source_record_key);

do $$
declare
  v_missing text;
begin
  select string_agg(distinct n, ', ') into v_missing
    from (
      select jsonb_array_elements_text(case jsonb_typeof(m.class_choices -> 'infusions_known')
               when 'array' then m.class_choices -> 'infusions_known'
               when 'string' then jsonb_build_array(m.class_choices -> 'infusions_known')
               else '[]'::jsonb end) as n
        from public.party_members m
      union all
      select a ->> 'name' from public.party_members m, jsonb_array_elements(coalesce(m.active_infusions, '[]'::jsonb)) a
    ) stored
   where not exists (select 1 from public.class_features f
                      where f.user_id is null and f.source_document_key = 'grimoire-system'
                        and f.mechanics -> 'option_of' ->> 'set' = 'artificer_infusion' and f.name = stored.n);
  if v_missing is not null then
    raise exception 'Stored infusion names with no infusion row: %', v_missing;
  end if;
end $$;

update public.party_members m
   set class_choices = jsonb_set(m.class_choices, '{infusions_known}', (
         select coalesce(jsonb_agg(to_jsonb(f.id::text) order by e.ord), '[]'::jsonb)
           from jsonb_array_elements_text(case jsonb_typeof(m.class_choices -> 'infusions_known')
                  when 'array' then m.class_choices -> 'infusions_known'
                  else jsonb_build_array(m.class_choices -> 'infusions_known') end) with ordinality e(n, ord)
           join public.class_features f
             on f.user_id is null and f.source_document_key = 'grimoire-system'
            and f.mechanics -> 'option_of' ->> 'set' = 'artificer_infusion' and f.name = e.n))
 where jsonb_typeof(m.class_choices -> 'infusions_known') in ('array', 'string');

update public.party_members m
   set active_infusions = (
         select coalesce(jsonb_agg(jsonb_build_object('feature_id', f.id, 'inv_item_id', a.v -> 'inv_item_id') order by a.ord), '[]'::jsonb)
           from jsonb_array_elements(m.active_infusions) with ordinality a(v, ord)
           join public.class_features f
             on f.user_id is null and f.source_document_key = 'grimoire-system'
            and f.mechanics -> 'option_of' ->> 'set' = 'artificer_infusion' and f.name = a.v ->> 'name')
 where jsonb_typeof(m.active_infusions) = 'array' and jsonb_array_length(m.active_infusions) > 0;

-- The table goes with its rows, its ring and updated_at triggers, and its RLS policies.
drop table public.class_option_texts;
delete from private.demo_campaign_tables where table_name = 'class_option_texts';

-- A hand-over no longer re-stamps class_option_texts; everything else is as 20261119232102 left it.
CREATE OR REPLACE FUNCTION private.move_campaign_content(p_campaign_id uuid, p_from uuid, p_to uuid, p_scoped_homebrew boolean, p_player_rows boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev_move  text := current_setting('grimoire.content_move', true);
  v_prev_quota text := current_setting('grimoire.bypass_quota', true);
begin
  -- The author guard (private.guard_content_author) lets this through, and
  -- re-stamped rows are not new rows to count against anyone's quota.
  perform set_config('grimoire.content_move', 'on', true);
  perform set_config('grimoire.bypass_quota', 'on', true);

  update public.calendar_events       set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.class_features        set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.crafting_recipes      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.custom_classes        set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.custom_subclasses     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.deities               set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.encounter_state       set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.encounters            set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.factions              set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.items                 set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.kin_links             set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.world_links           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.location_roads        set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.story_facts           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_entries         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_clues           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_force_steps     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_force_ticks     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_entry_quests    set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_peoples      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_arcs             set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_trash            set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_habitats      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_habitat_places set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_habitat_life  set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_clades set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_species set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_species_forms set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_species_links set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_species_yields set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_habitat_species set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_lore_passages   set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  -- Who wrote a passage moves with it (#1226 story 10): the journal tells a DM's passage from the player's
  -- by its author, so a passage the outgoing owner wrote must stay the DM's words.
  update public.canon_lore_passages   set author_id = p_to where campaign_id = p_campaign_id and author_id = p_from;
  update public.note_sorting          set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.notice_board_pins     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.notice_boards         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.locations             set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.loot_tables           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.notes                 set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.npc_inventory         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.npc_sets              set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.npcs                  set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.pantheons             set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.puzzle_rooms          set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.quests                set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.roll_tables           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.rules                 set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.scriptorium_documents set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.session_proposals     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.soundboard_broadcast  set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.soundboard_pages      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.soundboard_playlists  set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.soundboard_pads       set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.sounds                set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.species               set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.spells                set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_sessions     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;

  -- What a member writes as a player (their own character, its inventory and
  -- companions, journal entries on items, class option texts). A seat that
  -- rotates has written these before it took the chair, so handing the chair
  -- back leaves them where they are; a transfer and a deleted account move
  -- them, the first because the outgoing owner wrote them as DM, the second
  -- because otherwise they cascade away.
  if p_player_rows then
    update public.companions         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.party_inventory    set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.party_members      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.item_entries       set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  end if;

  -- Rows that carry an author but no campaign_id, scoped by their parent.
  update public.faction_npcs f set user_id = p_to
   where f.user_id = p_from
     and exists (select 1 from public.factions x where x.id = f.faction_id and x.campaign_id = p_campaign_id);
  update public.faction_party_members f set user_id = p_to
   where f.user_id = p_from
     and exists (select 1 from public.factions x where x.id = f.faction_id and x.campaign_id = p_campaign_id);
  update public.store_items si set user_id = p_to
   where si.user_id = p_from
     and exists (select 1 from public.locations l where l.id = si.location_id and l.campaign_id = p_campaign_id);
  update public.location_doors d set user_id = p_to
   where d.user_id = p_from
     and exists (select 1 from public.locations l where l.id = d.from_location_id and l.campaign_id = p_campaign_id);
  update public.location_map_regions r set user_id = p_to
   where r.user_id = p_from
     and exists (select 1 from public.locations l where l.id = r.site_location_id and l.campaign_id = p_campaign_id);
  update public.location_placements lp set user_id = p_to
   where lp.user_id = p_from
     and exists (select 1 from public.locations l where l.id = lp.location_id and l.campaign_id = p_campaign_id);
  update public.location_state_events e set user_id = p_to
   where e.user_id = p_from
     and exists (select 1 from public.locations l where l.id = e.location_id and l.campaign_id = p_campaign_id);

  if p_scoped_homebrew then
    update public.monsters         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.traps            set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.dungeon_maps     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.dungeon_features set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  end if;

  perform set_config('grimoire.content_move', coalesce(v_prev_move, ''), true);
  perform set_config('grimoire.bypass_quota', coalesce(v_prev_quota, ''), true);
end;
$function$

;
