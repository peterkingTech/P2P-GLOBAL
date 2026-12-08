-- 263 — Indexes for the hottest lookups (performance brief 2026-12-08).
--
-- Measured on 2026-12-08 (localhost, real data): sign-in and the main tabs walk plans → modules → lessons →
-- progress, and every lesson opens its sections, Scripture, questions and assignment by lesson id. Postgres does
-- NOT index foreign keys automatically, and the migrations only show a few indexes on these content tables (some
-- may have been created outside migrations, and unique constraints already provide some).
--
-- So each index below is created ONLY when the live table has no index whose leading column(s) already serve the
-- same lookup — never a duplicate. Additive; no data changes. Plain CREATE INDEX (these tables are tens of
-- thousands of rows: seconds). Rollback: drop the idx_p2p_263_* indexes.

create or replace function pg_temp.p2p_ensure_index(p_table text, p_cols text[], p_name text) returns text
  language plpgsql as $$
declare v_exists boolean;
begin
  if to_regclass('public.' || p_table) is null then return p_table || ': table missing, skipped'; end if;
  -- An existing index whose first columns are exactly p_cols (in order) already serves this lookup.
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
    -- Plan / curriculum structure (plan index, lock state, outlines)
    pg_temp.p2p_ensure_index('p2p_modules',               array['curriculum_id'],                       'idx_p2p_263_modules_curriculum'),
    pg_temp.p2p_ensure_index('p2p_lessons',               array['module_id'],                           'idx_p2p_263_lessons_module'),
    pg_temp.p2p_ensure_index('p2p_curriculums',           array['type', 'status'],                      'idx_p2p_263_curriculums_type_status'),
    pg_temp.p2p_ensure_index('p2p_curriculums',           array['parent_category_id'],                  'idx_p2p_263_curriculums_parent'),
    -- Opening a lesson
    pg_temp.p2p_ensure_index('p2p_lesson_sections',       array['lesson_id'],                           'idx_p2p_263_sections_lesson'),
    pg_temp.p2p_ensure_index('p2p_scriptures',            array['lesson_id'],                           'idx_p2p_263_scriptures_lesson'),
    pg_temp.p2p_ensure_index('p2p_reflection_questions',  array['lesson_id'],                           'idx_p2p_263_reflections_lesson'),
    pg_temp.p2p_ensure_index('p2p_assignments',           array['lesson_id'],                           'idx_p2p_263_assignments_lesson'),
    pg_temp.p2p_ensure_index('p2p_assignment_questions',  array['assignment_id'],                       'idx_p2p_263_assignment_questions_assignment'),
    -- A person's own progress (plan progress, lock state)
    pg_temp.p2p_ensure_index('p2p_lesson_progress',       array['user_id'],                             'idx_p2p_263_progress_user'),
    -- Translations of lists (POST /translations/curricula/cached) and single items
    pg_temp.p2p_ensure_index('p2p_content_translations',  array['content_type', 'content_id'],          'idx_p2p_263_translations_content'),
    -- Leader Preview (lib/leaderPreview.ts): what a leader leads, and what those communities study
    pg_temp.p2p_ensure_index('p2p_church_members',        array['user_id'],                             'idx_p2p_263_church_members_user'),
    pg_temp.p2p_ensure_index('p2p_family_members',        array['user_id'],                             'idx_p2p_263_family_members_user'),
    pg_temp.p2p_ensure_index('p2p_peer_circles',          array['leader_id'],                           'idx_p2p_263_circles_leader'),
    pg_temp.p2p_ensure_index('p2p_group_learning_journeys', array['family_id'],                         'idx_p2p_263_journeys_family'),
    pg_temp.p2p_ensure_index('p2p_group_learning_journeys', array['church_id'],                         'idx_p2p_263_journeys_church')
  ]) loop
    raise notice '%', r;
  end loop;
end $$;
