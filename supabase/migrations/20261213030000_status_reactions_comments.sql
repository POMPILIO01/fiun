-- Reacciones, comentarios y lista de vistas de los estados.
--
-- `status_views` ya existía (migración 20261213020000) pero estaba cerrada al
-- cliente. Añadimos `get_status_viewers` para que solo el autor de un estado
-- pueda consultar con nombre y foto quién lo vio.
--
-- Las reacciones viven en `status_reactions` (una por persona y estado) y los
-- comentarios en `status_comments`. Ambas tablas se borran en cascada cuando
-- se elimina el estado y tienen RLS para que cada cuenta solo pueda escribir
-- como ella misma.

create table if not exists public.status_reactions (
  status_id uuid not null references public.statuses(id) on delete cascade,
  reactor_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('like', 'funny')),
  created_at timestamptz not null default now(),
  primary key (status_id, reactor_id)
);

create index if not exists status_reactions_status_idx
  on public.status_reactions (status_id);

alter table public.status_reactions enable row level security;

drop policy if exists status_reactions_select on public.status_reactions;
create policy status_reactions_select
  on public.status_reactions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.statuses s
      where s.id = status_reactions.status_id
        and (s.expires_at > now() or s.profile_id = (select auth.uid()))
    )
  );

drop policy if exists status_reactions_insert on public.status_reactions;
create policy status_reactions_insert
  on public.status_reactions
  for insert
  to authenticated
  with check (
    reactor_id = (select auth.uid())
    and exists (
      select 1
      from public.statuses s
      where s.id = status_reactions.status_id
        and s.expires_at > now()
        and s.profile_id <> (select auth.uid())
    )
  );

drop policy if exists status_reactions_update on public.status_reactions;
create policy status_reactions_update
  on public.status_reactions
  for update
  to authenticated
  using (reactor_id = (select auth.uid()))
  with check (
    reactor_id = (select auth.uid())
    and exists (
      select 1
      from public.statuses s
      where s.id = status_reactions.status_id
        and s.expires_at > now()
        and s.profile_id <> (select auth.uid())
    )
  );

drop policy if exists status_reactions_delete on public.status_reactions;
create policy status_reactions_delete
  on public.status_reactions
  for delete
  to authenticated
  using (reactor_id = (select auth.uid()));

grant select, insert, update, delete
  on public.status_reactions to authenticated;

create table if not exists public.status_comments (
  id uuid primary key default gen_random_uuid(),
  status_id uuid not null references public.statuses(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 280),
  created_at timestamptz not null default now()
);

create index if not exists status_comments_status_idx
  on public.status_comments (status_id, created_at);

alter table public.status_comments enable row level security;

drop policy if exists status_comments_select on public.status_comments;
create policy status_comments_select
  on public.status_comments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.statuses s
      where s.id = status_comments.status_id
        and (s.expires_at > now() or s.profile_id = (select auth.uid()))
    )
  );

drop policy if exists status_comments_insert on public.status_comments;
create policy status_comments_insert
  on public.status_comments
  for insert
  to authenticated
  with check (
    author_id = (select auth.uid())
    and exists (
      select 1
      from public.statuses s
      where s.id = status_comments.status_id
        and s.expires_at > now()
    )
  );

drop policy if exists status_comments_delete on public.status_comments;
create policy status_comments_delete
  on public.status_comments
  for delete
  to authenticated
  using (
    author_id = (select auth.uid())
    or exists (
      select 1
      from public.statuses s
      where s.id = status_comments.status_id
        and s.profile_id = (select auth.uid())
    )
  );

grant select, insert, delete on public.status_comments to authenticated;

-- Solo el autor del estado puede consultar su lista de vistas. Se devuelven
-- nombre, usuario y foto para pintar la lista sin exponer otras columnas.
create or replace function public.get_status_viewers(p_status_id uuid)
returns table (
  viewer_id uuid,
  full_name text,
  username text,
  avatar_url text,
  viewed_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    sv.viewer_id,
    p.full_name,
    p.username,
    p.avatar_url,
    sv.created_at as viewed_at
  from public.status_views sv
  join public.profiles p on p.id = sv.viewer_id
  where sv.status_id = p_status_id
    and exists (
      select 1
      from public.statuses s
      where s.id = p_status_id
        and s.profile_id = (select auth.uid())
    )
  order by sv.created_at desc
  limit 200;
$$;

revoke all on function public.get_status_viewers(uuid) from public;
revoke all on function public.get_status_viewers(uuid) from anon;
grant execute on function public.get_status_viewers(uuid) to authenticated;
