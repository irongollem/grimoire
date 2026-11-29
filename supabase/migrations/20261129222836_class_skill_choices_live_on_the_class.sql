-- A class says how many skills it lets a character choose, and from which list (#1309).
--
-- One Fact, One Place (CLAUDE.md):
--   1. Where it lived: src/data/classSkillChoices.ts, a TypeScript table keyed by class NAME, read by the creation form
--      as CLASS_SKILL_CHOICES[f.class]. Every homebrew class, and any class the table did not name, fell back to
--      "2 from any" (CLAUDE.md, Don't Do This: "Don't recognise a rule by matching a name").
--   2. Why a column: it is a rule of the class, so it belongs on the class definition beside its saving throws, hit
--      die and proficiencies, read by the definition id a character is pinned to. Same audience, same cardinality.
--   3. What it replaces: the TypeScript table, deleted in the same change.
--
-- skill_choices empty means any skill. A custom class keeps what it had (2 from any) until its maker edits it.

alter table public.system_classes
  add column skill_choice_count smallint not null default 2
    constraint system_classes_skill_choice_count_check check (skill_choice_count between 0 and 18),
  add column skill_choices text[] not null default '{}';
alter table public.custom_classes
  add column skill_choice_count smallint not null default 2
    constraint custom_classes_skill_choice_count_check check (skill_choice_count between 0 and 18),
  add column skill_choices text[] not null default '{}';

comment on column public.system_classes.skill_choices is
  'Skills a character of this class chooses from at its first class level; empty means any.';
comment on column public.custom_classes.skill_choices is
  'Skills a character of this class chooses from at its first class level; empty means any.';

-- The official classes, from the table this replaces (5e SRD and 2024 PHB give the same choices).
update public.system_classes sc
   set skill_choice_count = v.n, skill_choices = v.skills
  from (values
    ('Artificer', 2, array['arcana', 'history', 'investigation', 'medicine', 'nature', 'perception', 'sleight_of_hand']::text[]),
    ('Barbarian', 2, array['animal_handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival']::text[]),
    ('Bard', 3, array[]::text[]),
    ('Cleric', 2, array['history', 'insight', 'medicine', 'persuasion', 'religion']::text[]),
    ('Druid', 2, array['arcana', 'animal_handling', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival']::text[]),
    ('Fighter', 2, array['acrobatics', 'animal_handling', 'athletics', 'history', 'insight', 'intimidation', 'perception', 'survival']::text[]),
    ('Monk', 2, array['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth']::text[]),
    ('Paladin', 2, array['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion']::text[]),
    ('Ranger', 3, array['animal_handling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival']::text[]),
    ('Rogue', 4, array['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'performance', 'persuasion', 'sleight_of_hand', 'stealth']::text[]),
    ('Sorcerer', 2, array['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion']::text[]),
    ('Warlock', 2, array['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion']::text[]),
    ('Wizard', 2, array['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion']::text[])
  ) as v(class_name, n, skills)
 where sc.class_name = v.class_name;
