-- Production's private.is_credential_column runs a body no migration holds (found by the #1324 baseline's drift
-- check, 3 Dec 2026: a schema dump of production against a database built from the migrations).
--
-- Production: p_column ~* '(api_key|secret|password|credential)' or p_column ~* '(^|_)token$', most likely a draft
-- of 20260811130935 applied before the file was revised. The file's body anchors the credential words to the end of
-- the name. Production's matched "secret" anywhere, so GDPR exports (export_user_data) dropped five columns that
-- refer to a campaign secret and hold no credential: canon_clues.secret_id, npc_memories.secret_id,
-- npc_memories.secret_entity_id, npc_memories.secret_entity_type and quest_beats.canon_secret_id. Nothing leaked; the
-- export lost references the subject is entitled to.
--
-- This restates the migration's own definition, so production and every fresh database read the same function.
-- One Fact, One Place: no table or column is added.

create or replace function private.is_credential_column(p_column text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_column ~* '(^|_)(api_key|secret_key|access_key|private_key|secret|credential|token)$'
      or p_column ~* 'password';
$$;
