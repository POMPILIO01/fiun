-- Reacciones con emoji a los mensajes del chat (por ejemplo, a una foto
-- abierta en el visor). Cada cuenta guarda una sola reacción por mensaje:
-- si elige otro emoji se actualiza y si repite el mismo se quita.

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, profile_id)
);

create index if not exists message_reactions_message_idx
  on public.message_reactions (message_id);

alter table public.message_reactions enable row level security;

drop policy if exists message_reactions_select on public.message_reactions;
create policy message_reactions_select
  on public.message_reactions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.messages m
      where m.id = message_reactions.message_id
        and public.is_conversation_member(m.conversation_id)
    )
  );

drop policy if exists message_reactions_insert on public.message_reactions;
create policy message_reactions_insert
  on public.message_reactions
  for insert
  to authenticated
  with check (
    profile_id = (select auth.uid())
    and exists (
      select 1
      from public.messages m
      where m.id = message_reactions.message_id
        and m.deleted_at is null
        and public.is_conversation_member(m.conversation_id)
    )
  );

drop policy if exists message_reactions_update on public.message_reactions;
create policy message_reactions_update
  on public.message_reactions
  for update
  to authenticated
  using (profile_id = (select auth.uid()))
  with check (
    profile_id = (select auth.uid())
    and exists (
      select 1
      from public.messages m
      where m.id = message_reactions.message_id
        and m.deleted_at is null
        and public.is_conversation_member(m.conversation_id)
    )
  );

drop policy if exists message_reactions_delete on public.message_reactions;
create policy message_reactions_delete
  on public.message_reactions
  for delete
  to authenticated
  using (profile_id = (select auth.uid()));

grant select, insert, update, delete
  on public.message_reactions to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'message_reactions'
    )
  then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
end
$$;
