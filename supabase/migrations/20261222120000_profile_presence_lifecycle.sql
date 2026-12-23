-- Presencia de usuarios con tres estados de ciclo de vida:
--   active     -> app abierta en primer plano con latido reciente (TTL 60 s)
--   background -> sesión activa pero app pausada / en otra app (TTL 24 h)
--   offline    -> sesión cerrada, sin conexión o latido vencido
--
-- El latido se guarda con la hora del servidor mediante `touch_presence` y la
-- expiración se calcula tanto aquí como en el cliente para evitar presencias
-- fantasma después de un cierre forzado.

alter table public.profiles
  add column if not exists presence_state text not null default 'offline';

alter table public.profiles
  drop constraint if exists profiles_presence_state_check;

alter table public.profiles
  add constraint profiles_presence_state_check
  check (presence_state in ('active', 'background', 'offline'));

-- Las cuentas existentes arrancan como desconectadas: no hay latido vivo.
update public.profiles
   set presence_state = 'offline'
 where presence_state is null;

create index if not exists profiles_presence_lookup_idx
  on public.profiles (presence_state, last_seen_at desc);

create or replace function public.fiun_effective_presence(
  p_state text,
  p_last_seen_at timestamptz
) returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_state = 'active'
      and p_last_seen_at is not null
      and p_last_seen_at >= now() - interval '60 seconds'
      then 'active'
    when p_state = 'background'
      and (p_last_seen_at is null
        or p_last_seen_at >= now() - interval '24 hours')
      then 'background'
    else 'offline'
  end;
$$;

create or replace function public.touch_presence(p_state text)
returns table(presence_state text, last_seen_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_state text := case
    when p_state in ('active', 'background', 'offline') then p_state
    else 'offline'
  end;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  update public.profiles
     set presence_state = v_state,
         last_seen_at = v_now
   where id = v_uid;

  if not found then
    return;
  end if;

  return query select v_state, v_now;
end;
$$;

revoke all on function public.touch_presence(text) from public;
grant execute on function public.touch_presence(text) to authenticated;

-- La búsqueda de contactos devuelve la presencia ya expirada por el servidor.
drop function if exists public.search_profiles(text, integer);

create function public.search_profiles(term text, max_results integer default 10)
returns table(
  id uuid,
  username text,
  full_name text,
  avatar_url text,
  status text,
  status_message text,
  presence_state text,
  last_seen_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with needle as (
    select lower(
      regexp_replace(
        regexp_replace(btrim(coalesce(term, '')), '^@+', ''),
        '[[:space:]]+',
        '',
        'g'
      )
    ) as q
  )
  select
    p.id,
    p.username,
    p.full_name,
    p.avatar_url,
    p.status,
    p.status_message,
    public.fiun_effective_presence(p.presence_state, p.last_seen_at)
      as presence_state,
    p.last_seen_at
  from public.profiles p
  cross join needle n
  where auth.uid() is not null
    and p.id <> auth.uid()
    and p.username is not null
    and n.q <> ''
    and (
      lower(regexp_replace(p.username, '[[:space:]]+', '', 'g')) like n.q || '%'
      or lower(regexp_replace(coalesce(p.full_name, ''), '[[:space:]]+', '', 'g')) like n.q || '%'
    )
  order by lower(p.username)
  limit least(greatest(coalesce(max_results, 10), 1), 25);
$$;

grant execute on function public.search_profiles(text, integer) to authenticated;
