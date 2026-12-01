-- #911 stack review: a smite says which spell its slot casts, so only a free cast of that spell can pay for it.
--
-- Where does this fact live today? Half of it: `mechanics.uses.free_spell` names the spell a use casts. The rider whose cost is
--   a spell slot did not say which spell it is, so any feature with a free cast (of any spell) paid for a smite.
-- Why can no existing table hold it? It does: the rider on the row itself (`mechanics.riders[].cost.spell`). No new column.
-- What does it replace? Nothing.
--
-- Only the official rows that hold both the free cast and the slot rider (2024 Paladin's Smite). A rider that already names a
-- spell is left alone.

update public.class_features cf
   set mechanics = jsonb_set(cf.mechanics, '{riders}', (
         select jsonb_agg(
                  case when r.rider -> 'cost' ->> 'kind' = 'spell_slot' and not (r.rider -> 'cost' ? 'spell')
                       then jsonb_set(r.rider, '{cost,spell}', cf.mechanics -> 'uses' -> 'free_spell')
                       else r.rider end
                  order by r.at)
           from jsonb_array_elements(cf.mechanics -> 'riders') with ordinality r(rider, at)))
 where cf.user_id is null
   and cf.mechanics -> 'uses' ? 'free_spell'
   and jsonb_typeof(cf.mechanics -> 'riders') = 'array'
   and exists (select 1 from jsonb_array_elements(cf.mechanics -> 'riders') x(rider)
                where x.rider -> 'cost' ->> 'kind' = 'spell_slot' and not (x.rider -> 'cost' ? 'spell'));
