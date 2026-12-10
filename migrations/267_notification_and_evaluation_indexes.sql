-- 267 — Two missing indexes found in the full-app fault review (2026-12-10). PROPOSED — NOT APPLIED.
--
-- Measured on production, read-only (2026-12-10):
--   * p2p_notifications has NO index on user_id. Every unread badge count / notification list
--     (user_id = $1 and read = $2) scans the whole table: 243 ms for one person's count, 116 ms average over
--     7,388 calls. It grows with every notification sent.
--   * p2p_lesson_evaluations has NO index on submission_id. Kingdom School Foundations progress
--     (p2p_core_curriculum_progress) and the evaluation views look up "the latest evaluation of this submission"
--     per submission: a full scan each time (118,382 sequential scans recorded). Foundations progress took 4.8 s
--     cold and once hit the statement timeout (error 57014) → "Couldn't load Kingdom School Foundations."
--
-- Same rules as 263: each index is created ONLY when the live table has no index whose leading column(s) already
-- serve the lookup — never a duplicate. Additive; no data changes; plain CREATE INDEX (thousands of rows: well
-- under a second). Rollback: drop index idx_p2p_267_notifications_user_read, idx_p2p_267_evaluations_submission.

create or replace function pg_temp.p2p_ensure_index(p_table text, p_cols text[], p_name text) returns text
  language plpgsql as $$
declare v_exists boolean;
begin
  if to_regclass('public.' || p_table) is null then return p_table || ': table missing, skipped'; end if;
  select exists (
    select 1
      from pg_index i
      join pg_class t on t.oid = i.indrelid and t.relname = p_table
      join pg_namespace n on n.oid = t.relnamespace and n.nspname = 'public'
     where (select array_agg(a.attname::text order by k.ord)
              from unnest(i.indkey::int2[]) with ordinality as k(attnum, ord)
              join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
             where k.ord <= array_length(p_cols, 1)) = p_cols
  ) into v_exists;
  if v_exists then return p_table || '(' || array_to_string(p_cols, ',') || '): already indexed'; end if;
  execute format('create index if not exists %I on public.%I (%s)', p_name, p_table,
                 (select string_agg(quote_ident(c), ', ') from unnest(p_cols) c));
  return p_table || '(' || array_to_string(p_cols, ',') || '): CREATED ' || p_name;
end $$;

do $$
declare r text;
begin
  for r in select unnest(array[
    -- Notification badge / list for one person
    pg_temp.p2p_ensure_index('p2p_notifications',      array['user_id', 'read'],   'idx_p2p_267_notifications_user_read'),
    -- Latest evaluation of a submission (Foundations progress, evaluation status)
    pg_temp.p2p_ensure_index('p2p_lesson_evaluations', array['submission_id'],     'idx_p2p_267_evaluations_submission')
  ]) loop
    raise notice '%', r;
  end loop;
end $$;
