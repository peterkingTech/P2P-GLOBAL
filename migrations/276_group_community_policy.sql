-- APPLIED to production 2026-12-12 (owner: "apply all pending migrations"; guarded apply, all checks PASS, backup P2P-Backups/before-272-274-275-276-2026-12-12T20-08-24-497Z.json).
-- 276 — P2P Global Default Community Policy for every group (owner brief 2026-12-12, platform-wide part 1).
--
-- Audit 2026-12-12: groups are p2p_conversations (private_group 5, family 4 live); communities (245) 0. No group
-- policy, rules text or acceptance record exists. Reporting exists (p2p_report_content → p2p_content_flags);
-- removing members and admin roles exist (245, API /groups). Missing: policy version + acceptance, and a way to
-- restrict or suspend a member's participation short of removal.
--
-- • The policy text lives in the app/API (lib/communityPolicy.ts, version 1); its version is recorded here.
-- • Every existing and new group/family/community gets policy_version 1 — nothing else about them changes, and no
--   message, member or setting is removed. Owners and admins cannot switch the policy off (no column to do so).
-- • Members acknowledge the policy once per version (on joining, or the first time they open a group after this).
-- • Restrictions are proportionate and time-limited, never automatic from a report; every action is recorded.
-- API-ONLY tables (RLS on, no client grants).

begin;

create table if not exists public.p2p_community_policy_versions (
  version int primary key,
  title text not null,
  summary text not null,
  effective_at timestamptz not null default now()
);
insert into public.p2p_community_policy_versions (version, title, summary)
values (1, 'P2P Global Default Community Policy', 'No abuse, harassment, threats, hate, scams, fundraising or money requests, advertising, buying and selling, spam, phishing, sharing others'' private information, sexual exploitation or grooming, or illegal activity.')
on conflict (version) do nothing;

alter table public.p2p_conversations add column if not exists policy_version int not null default 1
  references public.p2p_community_policy_versions(version);
alter table public.p2p_communities add column if not exists policy_version int not null default 1
  references public.p2p_community_policy_versions(version);

create table if not exists public.p2p_policy_acceptances (
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  policy_version int not null references public.p2p_community_policy_versions(version),
  accepted_at timestamptz not null default now(),
  context text,                                                  -- 'join' | 'first_open' | 'first_post'
  primary key (user_id, policy_version)
);

create table if not exists public.p2p_group_member_restrictions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.p2p_conversations(id) on delete cascade,
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  kind text not null check (kind in ('posting_restricted', 'suspended')),
  reason text not null,
  policy_rule text,                                              -- which rule of the policy
  flag_id uuid references public.p2p_content_flags(id) on delete set null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,                                           -- null = until lifted
  created_by uuid references public.p2p_profiles(id) on delete set null,
  lifted_at timestamptz,
  lifted_by uuid references public.p2p_profiles(id) on delete set null,
  appeal_note text,
  created_at timestamptz not null default now()
);
create index if not exists p2p_group_member_restrictions_active_idx on public.p2p_group_member_restrictions (conversation_id, user_id) where lifted_at is null;

-- Posting rule (extends 245's trigger idea): a member with an active restriction cannot post in that group.
create or replace function public.p2p_group_restriction_blocks_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from p2p_group_member_restrictions r
             where r.conversation_id = new.conversation_id and r.user_id = new.sender_id and r.lifted_at is null
               and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now())) then
    raise exception 'You can''t post in this group right now (community policy).';
  end if;
  return new;
end $$;
drop trigger if exists p2p_group_restriction_blocks_post on public.p2p_messages;
create trigger p2p_group_restriction_blocks_post before insert on public.p2p_messages
  for each row execute function public.p2p_group_restriction_blocks_post();
revoke all on function public.p2p_group_restriction_blocks_post() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['p2p_community_policy_versions', 'p2p_policy_acceptances', 'p2p_group_member_restrictions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
  end loop;
end $$;
-- Everyone may read the policy versions (titles/summaries are public text).
grant select on public.p2p_community_policy_versions to authenticated;
drop policy if exists "Anyone signed in reads policy versions" on public.p2p_community_policy_versions;
create policy "Anyone signed in reads policy versions" on public.p2p_community_policy_versions for select to authenticated using (true);

commit;
