-- The 2024 SRD's fighting style feats act (#911): Archery, Great Weapon Fighting and Two-Weapon Fighting had empty rules. The 2014 styles
-- are options, not rows (src/data/fightingStyles.ts). No table and no column: `mechanics` is where a feature's rules are.
update public.class_features f
   set mechanics = r.mechanics
  from (values
    ('srd-2024', 'Archery', '{"passive":[{"kind":"d20_bonus","test":{"roll":"attack","weapon":"ranged","with":"weapon"},"add":[{"kind":"flat","value":2}]}]}'::jsonb),
    ('srd-2024', 'Great Weapon Fighting', '{"weapon_dice":[{"applies_to":"melee_two_hands","which":"all","treat_below_as":3}]}'::jsonb),
    ('srd-2024', 'Two-Weapon Fighting', '{"passive":[{"kind":"offhand_damage"}]}'::jsonb)
  ) r(doc, name, mechanics)
 where f.user_id is null and f.kind = 'feat' and f.source_document_key = r.doc and f.name = r.name
   -- Only a row nobody has filled in: an admin's own rules stand.
   and f.mechanics = '{}'::jsonb;
