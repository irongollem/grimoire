-- The price of refining a picture (#278): one edit of an entity's existing picture through the `refine-picture`
-- edge function, keeping its composition and changing what the DM asks for.
--
-- One fact, one place: no table or column is added. A generation type is a row of `ai_generation_credit_costs`,
-- the table every generator is priced from; this adds the one row the new function charges. It is priced like
-- the other single OpenAI image edits (`entity_cutout`, `illuminate_picture`): 50 credits before the provider and
-- size multipliers. No quality tier, so it renders at the provider's own default until an admin sets one.
insert into public.ai_generation_credit_costs (generation_type, label, credit_cost, sort_order, image_quality_tier)
values ('entity_refine', 'Refine picture (AI)', 50.00, 16, null)
on conflict (generation_type) do nothing;
