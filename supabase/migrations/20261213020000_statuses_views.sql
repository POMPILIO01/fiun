-- Vistas de los estados.
-- Guardamos una vista por persona y estado (sin contar al propio autor) para
-- poder mostrar un contador real en el bloque de "Mis estados". El contador
-- vive en `statuses.views` y lo mantiene un trigger al insertar en
-- `status_views`.

create table if not exists public.status_views (
  status_id uuid not null references public.statuses(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (status_id, viewer_id)
);

create index if not exists status_views_viewer_idx
  on public.status_views (viewer_id);

alter table public.status_views enable row level security;

-- Solo la función `register_status_view` escribe en esta tabla; así nadie
-- puede inflar contadores desde el cliente.
revoke all on table public.status_views from anon, authenticated;
grant all on table public.status_views to service_role;

alter table public.statuses
  add column if not exists views integer not null default 0;

alter table public.statuses
  drop constraint if exists statuses_views_nonnegative;

alter table public.statuses
  add constraint statuses_views_nonnegative check (views >= 0);

-- Incrementa el contador del estado cuando entra una vista nueva.
create or replace function public.bump_status_view_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.statuses
  set views = views + 1
  where id = new.status_id;

  return new;
end;
$$;

drop trigger if exists status_views_bump_count on public.status_views;
create trigger status_views_bump_count
  after insert on public.status_views
  for each row execute function public.bump_status_view_count();

-- Registra la vista del usuario autenticado y devuelve el total actualizado.
-- No cuenta las vistas del propio autor ni las de estados expirados.
create or replace function public.register_status_view(p_status_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  total integer;
begin
  if auth.uid() is null then
    return 0;
  end if;

  if exists (
    select 1
    from public.statuses
    where id = p_status_id
      and profile_id <> auth.uid()
      and expires_at > now()
  ) then
    insert into public.status_views (status_id, viewer_id)
    values (p_status_id, auth.uid())
    on conflict (status_id, viewer_id) do nothing;
  end if;

  select views into total
  from public.statuses
  where id = p_status_id;

  return coalesce(total, 0);
end;
$$;

revoke all on function public.register_status_view(uuid) from public;
grant execute on function public.register_status_view(uuid) to authenticated;
