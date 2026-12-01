-- A touched entity's name is read from the entity (#1292 first-pass row 3). `dm_note_touches.entity_label` was a copy of it, taken when
-- the note was written: a renamed place kept its old name in "This session", and a deleted one stayed listed.
alter table public.dm_note_touches drop column entity_label;

-- A price per second of audio: null in every row, read and written by nothing (the column pass of #1292).
alter table public.ai_model_pricing drop column cost_per_audio_second_usd;
