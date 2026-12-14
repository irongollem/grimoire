-- p_session_notes_only means a session's recap (#1437). notes.session_id now only says a note was written during a
-- session, so filtering on it let the DM's other notes take the Chronicler's few "what came before" matches.
-- Only that line changes; grants carry over with create or replace.

-- The function's SET "hnsw.iterative_scan" is refused ("permission denied to set parameter") until pgvector is
-- loaded in this session; a first use loads it.
select '[1]'::extensions.vector;

create or replace function public.match_campaign_notes(query_embedding extensions.vector, p_campaign_id uuid, p_owner_id uuid, p_embedding_model text, p_exclude_id uuid, p_session_notes_only boolean, match_count integer) RETURNS TABLE(id uuid, title text, session_num integer, distance double precision)
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'extensions'
    SET "hnsw.iterative_scan" TO 'strict_order'
    AS $$
  select
    n.id,
    n.title,
    s.number,
    e.embedding <=> query_embedding as distance
  from public.note_embeddings e
  join public.notes n on n.id = e.note_id
  left join public.campaign_sessions s on s.id = n.session_id
  where (
      (
        n.campaign_id = p_campaign_id
        and (
          n.user_id = p_owner_id
          or exists (
            select 1
            from public.campaign_members cm
            where cm.campaign_id = p_campaign_id
              and cm.user_id = n.user_id
              and cm.role = 'dm'
          )
        )
      )
      or (n.campaign_id is null and n.user_id = p_owner_id)
    )
    and e.embedding_model = p_embedding_model
    and (p_exclude_id is null or n.id <> p_exclude_id)
    and (not p_session_notes_only or s.recap_note_id = n.id)
  order by e.embedding <=> query_embedding
  limit match_count;
$$;
