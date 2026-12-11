-- APPLIED to production 2026-12-11 (owner approved; guarded apply, backup P2P-Backups/before-271-2026-12-11T20-39-12-725Z.json).
-- 271 — Delete Chat (for me) and Clear Chat, like WhatsApp. Owner 2026-12-11: "implement Delete Chat … not simply
-- hiding a conversation temporarily from the interface".
--
-- Why a database change is needed: the choice must survive a refresh, logging out and in, and a second phone, so it
-- has to be stored on the server — per person, per chat. Each person already has their own row of chat settings
-- (p2p_conversation_settings: pin, favourite, mute; only they can read or change it). Two empty columns are added there:
--
--   hidden_at  — "Delete chat": the chat leaves this person's Chats list. It comes back by itself as soon as there is a
--                message newer than this moment (someone writes, or the person writes again).
--   cleared_at — "Clear chat" (and Delete chat): this person no longer sees messages from before this moment.
--
-- Nothing is deleted. No message, member, group, file or other person's row is touched: other participants keep their
-- complete history and see no change. Leaving a group stays a separate action.
--
-- p2p_chat_remove_for_me(conversation, mode) does it in one step, with the SERVER's clock (a phone with a wrong clock
-- must not hide the next real message) and marks the chat read for this person so old messages stop counting as
-- unread (badge numbers, push badges). Only a member of the chat can do it, only for themselves. Crisis-support
-- threads cannot be removed or cleared (they must stay visible to the person who asked for help).
--
-- Additive only. Rollback: drop the function and the two columns.

alter table public.p2p_conversation_settings add column if not exists hidden_at timestamptz;
alter table public.p2p_conversation_settings add column if not exists cleared_at timestamptz;

comment on column public.p2p_conversation_settings.hidden_at is
  'Delete chat (for me): hidden from this person''s chat list until a message newer than this arrives. NULL = shown.';
comment on column public.p2p_conversation_settings.cleared_at is
  'Clear chat / Delete chat (for me): this person does not see messages created at or before this moment. NULL = full history.';

create or replace function public.p2p_chat_remove_for_me(p_conversation_id uuid, p_mode text default 'delete')
returns timestamptz
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_now timestamptz := now();
begin
  if v_me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if p_mode not in ('delete', 'clear') then
    raise exception 'mode must be delete or clear' using errcode = '22023';
  end if;
  if not exists (select 1 from p2p_conversation_members where conversation_id = p_conversation_id and user_id = v_me) then
    raise exception 'Not a member of this chat' using errcode = '42501';
  end if;
  if exists (select 1 from p2p_conversations where id = p_conversation_id and crisis_type is not null) then
    raise exception 'Support conversations stay in your list' using errcode = '42501';
  end if;

  insert into p2p_conversation_settings (user_id, conversation_id, hidden_at, cleared_at, is_pinned, updated_at)
  values (v_me, p_conversation_id, case when p_mode = 'delete' then v_now end, v_now, false, v_now)
  on conflict (user_id, conversation_id) do update set
    hidden_at  = case when p_mode = 'delete' then v_now else p2p_conversation_settings.hidden_at end,
    cleared_at = v_now,
    is_pinned  = case when p_mode = 'delete' then false else p2p_conversation_settings.is_pinned end,
    updated_at = v_now;

  -- Everything up to now is read for this person (unread counts and push badges).
  update p2p_conversation_members set last_read_at = greatest(coalesce(last_read_at, v_now), v_now)
   where conversation_id = p_conversation_id and user_id = v_me;

  return v_now;
end $$;

comment on function public.p2p_chat_remove_for_me(uuid, text) is
  'Delete chat (mode delete: hide + clear) or Clear chat (mode clear) for the signed-in member only. Nothing is deleted.';

revoke all on function public.p2p_chat_remove_for_me(uuid, text) from public, anon;
grant execute on function public.p2p_chat_remove_for_me(uuid, text) to authenticated;
