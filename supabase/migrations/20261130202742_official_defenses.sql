-- #911 wave 6a: the defenses the books state outright, as effects on the rows that state them.
--
-- Where does this fact live today? Only in the prose of the official features and species traits ("You have resistance
--   to fire damage"). Since wave 6a a fight reads resistances, immunities and condition immunities from
--   `class_features.mechanics.passive`, which holds none for these rows.
-- Why can no existing table hold it? One does: this fills `mechanics.passive` on the rows themselves. No new column.
-- What does it replace? Nothing yet stored; the prose stays as the words of the rule.
--
-- Chosen by hand from each row's own text: only what is always on (or on while Raging, which the rules know). What needs
-- an action, a choice (draconic ancestry, a fiendish legacy, Fiendish Resilience) or a place (dim light) stays prose. An
-- aura is given to its owner; the allies in it wait for auras in the rules. 2014 "immune to poison" is immunity to poison
-- damage and to the Poisoned condition. A feature row is found by its id and its name together, a species trait by its
-- library species, its subrace and its name, once, here: a row that is not there (an environment without the library) is
-- skipped and reported, and one that already holds an effect of the same kind is left alone.

create temp table defenses_new (feature_id uuid, effects jsonb);

insert into defenses_new
select cf.id, v.effects from (values
  ('5bb1146e-a75a-464a-9134-eaf74a1d0d3e'::uuid, 'Counter Enchantment', '[{"kind":"condition_immunity","conditions":["Charmed"]}]'::jsonb),
  ('3184e4d3-4930-4a4c-a2a6-0be88902db77'::uuid, 'Icewalker', '[{"kind":"defense","level":"resistance","damage_types":["cold"]}]'::jsonb),
  ('01856c07-0d25-45af-9c2b-53070224f5e2'::uuid, 'Necrotic Acclimation', '[{"kind":"defense","level":"resistance","damage_types":["necrotic"]}]'::jsonb),
  ('da37ed1f-be70-4e30-8ad2-ed5cb57c520e'::uuid, 'Reverberating Quintessence', '[{"kind":"condition_immunity","conditions":["Deafened"]},{"kind":"sense","sense":"tremorsense","feet":10}]'::jsonb),
  ('5da18f26-cf3d-4048-8476-0ef6462568f2'::uuid, 'Serpent''s Blood', '[{"kind":"condition_immunity","conditions":["Poisoned"]},{"kind":"defense","level":"resistance","damage_types":["poison"]}]'::jsonb),
  ('20c1b45b-0596-4d5d-9444-b72d28275b50'::uuid, 'Spore Form', '[{"kind":"defense","level":"immunity","damage_types":["poison"]},{"kind":"condition_immunity","conditions":["Poisoned"]}]'::jsonb),
  ('b46845e1-98c8-432a-ad42-1a57ce4ca8d9'::uuid, 'Strike from the Dark', '[{"kind":"condition_immunity","conditions":["Frightened"]}]'::jsonb),
  ('a4fb4a7c-f4bd-4e81-8d6a-de20a785e91d'::uuid, 'Unearthly Barrier', '[{"kind":"defense","level":"resistance","damage_types":["bludgeoning","piercing","slashing"],"unless":["magical"]}]'::jsonb),
  ('4004fb11-9de7-4bc1-a10d-eb2acf102eb1'::uuid, 'Mental Barrier', '[{"kind":"defense","level":"resistance","damage_types":["psychic"]}]'::jsonb),
  ('4ca54fde-960c-4d39-9c2f-1302217c1e92'::uuid, 'Purity of Body', '[{"kind":"defense","level":"immunity","damage_types":["poison"]},{"kind":"condition_immunity","conditions":["Poisoned"]}]'::jsonb),
  ('d8c0c1a4-57a7-4fc1-bdb9-36e7fcf7046e'::uuid, 'Nature''s Ward', '[{"kind":"defense","level":"immunity","damage_types":["poison"]},{"kind":"condition_immunity","conditions":["Poisoned"]}]'::jsonb),
  ('3a6694a3-4140-4856-85b1-7c8096b663f4'::uuid, 'Aura of Courage', '[{"kind":"condition_immunity","conditions":["Frightened"]}]'::jsonb),
  ('76aa5323-f88c-46a3-82bb-386e72746dc8'::uuid, 'Aura of Courage', '[{"kind":"condition_immunity","conditions":["Frightened"]}]'::jsonb),
  ('a4bfde14-b538-4186-b80a-fe5c8d4c395d'::uuid, 'Aura of Devotion', '[{"kind":"condition_immunity","conditions":["Charmed"]}]'::jsonb),
  ('e67e4bff-4205-4a9a-aa72-6eaacc1d5189'::uuid, 'Aura of Devotion', '[{"kind":"condition_immunity","conditions":["Charmed"]}]'::jsonb),
  ('2ee64535-0e19-42fe-87db-6a631fb9b16c'::uuid, 'Mindless Rage', '[{"kind":"condition_immunity","conditions":["Charmed","Frightened"],"when":{"condition":"Raging"}}]'::jsonb),
  ('a596990b-cdfe-4c91-9be9-3d550a475ea0'::uuid, 'Mindless Rage', '[{"kind":"condition_immunity","conditions":["Charmed","Frightened"],"when":{"condition":"Raging"}}]'::jsonb),
  ('53b8cfb3-fa97-45be-84e6-e7d69ea458c1'::uuid, 'Hellish Aspect', '[{"kind":"defense","level":"resistance","damage_types":["fire"],"when":{"condition":"Raging"}}]'::jsonb)
) as v(id, name, effects) join public.class_features cf on cf.id = v.id and cf.name = v.name;

with wanted(species_id, subrace, trait, effects) as (values
  ('grimoire_aasimar', '', 'Gravebane Blood', '[{"kind":"defense","level":"resistance","damage_types":["necrotic","radiant"]}]'::jsonb),
  ('grimoire_elementborn', 'Fire', 'Cinder Hide', '[{"kind":"defense","level":"resistance","damage_types":["fire"]}]'::jsonb),
  ('grimoire_elementborn', 'Earth', 'Mountain Bones', '[{"kind":"defense","level":"resistance","damage_types":["bludgeoning"],"unless":["magical"]}]'::jsonb),
  ('grimoire_elementborn', 'Water', 'Brine Spray', '[{"kind":"defense","level":"resistance","damage_types":["acid"]}]'::jsonb),
  ('grimoire_elementborn', 'Air', 'Storm Veins', '[{"kind":"defense","level":"resistance","damage_types":["lightning"]}]'::jsonb),
  ('grimoire_serpentkin', '', 'Venom Ward', '[{"kind":"defense","level":"resistance","damage_types":["poison"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["poisoned"]}}]'::jsonb),
  ('grimoire_starfarer', '', 'Steady Thought', '[{"kind":"defense","level":"resistance","damage_types":["psychic"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["charmed","frightened"]}}]'::jsonb),
  ('grimoire_stillwarden', '', 'Inner Citadel', '[{"kind":"defense","level":"resistance","damage_types":["psychic"]}]'::jsonb),
  ('grimoire_triton', '', 'Cold Water Hide', '[{"kind":"defense","level":"resistance","damage_types":["cold"]}]'::jsonb),
  ('grimoire_2024_aasimar', '', 'Gravebane Blood', '[{"kind":"defense","level":"resistance","damage_types":["necrotic","radiant"]}]'::jsonb),
  ('grimoire_2024_elementborn', 'Fire', 'Cinder Hide', '[{"kind":"defense","level":"resistance","damage_types":["fire"]}]'::jsonb),
  ('grimoire_2024_elementborn', 'Earth', 'Mountain Bones', '[{"kind":"defense","level":"resistance","damage_types":["bludgeoning"],"unless":["magical"]}]'::jsonb),
  ('grimoire_2024_elementborn', 'Water', 'Brine Spray', '[{"kind":"defense","level":"resistance","damage_types":["acid"]}]'::jsonb),
  ('grimoire_2024_elementborn', 'Air', 'Storm Veins', '[{"kind":"defense","level":"resistance","damage_types":["lightning"]}]'::jsonb),
  ('grimoire_2024_serpentkin', '', 'Venom Ward', '[{"kind":"defense","level":"resistance","damage_types":["poison"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["poisoned"]}}]'::jsonb),
  ('grimoire_2024_starfarer', '', 'Steady Thought', '[{"kind":"defense","level":"resistance","damage_types":["psychic"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["charmed","frightened"]}}]'::jsonb),
  ('grimoire_2024_stillwarden', '', 'Inner Citadel', '[{"kind":"defense","level":"resistance","damage_types":["psychic"]}]'::jsonb),
  ('grimoire_2024_triton', '', 'Cold Water Hide', '[{"kind":"defense","level":"resistance","damage_types":["cold"]}]'::jsonb),
  ('srd_srd_dwarf', '', 'Dwarven Resilience', '[{"kind":"defense","level":"resistance","damage_types":["poison"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["poison","poisoned"]}}]'::jsonb),
  ('srd_srd_2024_dwarf', '', 'Dwarven Resilience', '[{"kind":"defense","level":"resistance","damage_types":["poison"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["poisoned"]}}]'::jsonb),
  ('srd_srd_tiefling', '', 'Hellish Resistance', '[{"kind":"defense","level":"resistance","damage_types":["fire"]}]'::jsonb),
  ('srd_srd_elf', '', 'Fey Ancestry', '[{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["charmed"]}}]'::jsonb),
  ('srd_srd_2024_elf', '', 'Fey Ancestry', '[{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["charmed"]}}]'::jsonb),
  ('srd_srd_half_elf', '', 'Fey Ancestry', '[{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["charmed"]}}]'::jsonb),
  ('srd_toh_drow', '', 'Fey Ancestry', '[{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["charmed"]}}]'::jsonb),
  ('srd_toh_darakhul', '', 'Undead Resilience', '[{"kind":"defense","level":"resistance","damage_types":["necrotic","poison"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["charmed","poisoned"]}}]'::jsonb),
  ('srd_toh_derro', 'Uncorrupted', 'Psychic Barrier', '[{"kind":"defense","level":"resistance","damage_types":["psychic"]}]'::jsonb),
  ('srd_toh_drow', 'Fever-Bit', 'Deathly Resilience', '[{"kind":"defense","level":"resistance","damage_types":["necrotic"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"death_save"}}]'::jsonb),
  ('srd_toh_gearforged', '', 'Construct Resilience', '[{"kind":"defense","level":"resistance","damage_types":["poison"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["poisoned"]}}]'::jsonb),
  ('srd_toh_mushroomfolk', '', 'Fungoid Form', '[{"kind":"defense","level":"resistance","damage_types":["poison"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["poison","poisoned"]}}]'::jsonb),
  ('srd_toh_mushroomfolk', 'Acid Cap', 'Acid Cap Resistance', '[{"kind":"defense","level":"resistance","damage_types":["acid"]}]'::jsonb),
  ('srd_toh_satarre', '', 'A Friend to Death', '[{"kind":"defense","level":"resistance","damage_types":["necrotic"]}]'::jsonb),
  ('srd_toh_shade', '', 'Spectral Resilience', '[{"kind":"defense","level":"resistance","damage_types":["necrotic"]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"save","against":["poison","poisoned","disease"]}}]'::jsonb)
), maps as (
  select ls.id as species_id, ''::text as subrace, ls.features as features from public.library_species ls
  union all
  select ls.id, s ->> 'name', s -> 'features'
  from public.library_species ls,
       jsonb_array_elements(case when jsonb_typeof(ls.subraces) = 'array' then ls.subraces else '[]'::jsonb end) s
), listed as (
  select m.species_id, m.subrace, f.value as feature_id
  from maps m, jsonb_each(case when jsonb_typeof(m.features) = 'object' then m.features else '{}'::jsonb end) l,
       jsonb_array_elements_text(l.value) f
)
insert into defenses_new
select cf.id, w.effects
from wanted w
join listed l on l.species_id = w.species_id and l.subrace = w.subrace
join public.class_features cf on cf.id::text = l.feature_id and cf.name = w.trait and cf.kind = 'species_trait' and cf.user_id is null;

do $$
declare v_n integer;
begin
  select count(*) into v_n from defenses_new;
  raise notice 'official_defenses: % of 51 rows found', v_n;
end $$;

update public.class_features cf
   set mechanics = coalesce(cf.mechanics, '{}'::jsonb)
                   || jsonb_build_object('passive', coalesce(cf.mechanics -> 'passive', '[]'::jsonb) || n.effects)
  from defenses_new n
 where n.feature_id = cf.id
   and not exists (
     select 1 from jsonb_array_elements(coalesce(cf.mechanics -> 'passive', '[]'::jsonb)) have
     where have ->> 'kind' in (select e ->> 'kind' from jsonb_array_elements(n.effects) e));

drop table defenses_new;
