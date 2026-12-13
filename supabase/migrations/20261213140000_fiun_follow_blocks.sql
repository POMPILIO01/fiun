-- Fiun: bloquear contactos.
--
-- Al bloquear a alguien:
--   * se rompe cualquier conexión o solicitud existente en ambos sentidos;
--   * esa persona ya no puede volver a enviarte una solicitud de seguimiento;
--   * tampoco puede ver tus estados ni enviarte zumbidos, porque la conexión
--     deja de existir.
--
-- El bloqueo es privado: solo la persona que bloquea puede ver y quitar su
-- propia lista.

create table if not exists public.follow_blocks (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint follow_blocks_pkey primary key (owner_id, blocked_id),
  constraint follow_blocks_not_self check (owner_id <> blocked_id)
);

create index if not exists follow_blocks_blocked_idx
  on public.follow_blocks (blocked_id);

alter table public.follow_blocks enable row level security;

drop policy if exists follow_blocks_select on public.follow_blocks;
create policy follow_blocks_select on public.follow_blocks
  for select to authenticated
  using (owner_id = auth.uid());

-- Todas las altas y bajas pasan por las funciones de abajo, así que no se
-- conceden políticas de insert/update/delete.

create or replace function public.fiun_is_blocked(owner uuid, other uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.follow_blocks b
    where b.owner_id = owner
      and b.blocked_id = other
  );
$$;

revoke all on function public.fiun_is_blocked(uuid, uuid) from public;
revoke all on function public.fiun_is_blocked(uuid, uuid) from authenticated;

create or replace function public.fiun_block_user(p_other uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Necesitas iniciar sesión.';
  end if;

  if p_other is null or p_other = me then
    raise exception 'Usuario inválido.';
  end if;

  if not exists (select 1 from public.profiles where id = p_other) then
    raise exception 'No encontramos ese usuario.';
  end if;

  insert into public.follow_blocks (owner_id, blocked_id)
  values (me, p_other)
  on conflict (owner_id, blocked_id) do nothing;

  -- Se rompe la conexión y se elimina cualquier solicitud pendiente en los
  -- dos sentidos. Al desaparecer la relación, tampoco ve los estados.
  delete from public.follows
   where (requester_id = me and target_id = p_other)
      or (requester_id = p_other and target_id = me);
end;
$$;

create or replace function public.fiun_unblock_user(p_other uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Necesitas iniciar sesión.';
  end if;

  delete from public.follow_blocks
   where owner_id = me
     and blocked_id = p_other;
end;
$$;

revoke all on function public.fiun_block_user(uuid) from public;
revoke all on function public.fiun_unblock_user(uuid) from public;
grant execute on function public.fiun_block_user(uuid) to authenticated;
grant execute on function public.fiun_unblock_user(uuid) to authenticated;

-- Envío de solicitud: se rechaza si la otra persona bloqueó al remitente o si
-- el remitente tiene bloqueada a esa persona.
create or replace function public.fiun_request_follow(p_target uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Necesitas iniciar sesión.';
  end if;

  if p_target is null or p_target = me then
    raise exception 'Usuario inválido.';
  end if;

  if not exists (select 1 from public.profiles where id = p_target) then
    raise exception 'No encontramos ese usuario.';
  end if;

  if public.fiun_is_blocked(p_target, me) then
    raise exception 'Esta persona no acepta nuevas solicitudes.';
  end if;

  if public.fiun_is_blocked(me, p_target) then
    raise exception 'Desbloquea a esta persona antes de enviarle una solicitud.';
  end if;

  insert into public.follows (requester_id, target_id, status)
  values (me, p_target, 'pending')
  on conflict (requester_id, target_id) do update
    set status = 'pending',
        responded_at = null,
        created_at = now()
    where public.follows.status = 'rejected';

  if exists (
    select 1 from public.follows f
    where f.requester_id = p_target
      and f.target_id = me
      and f.status = 'pending'
  ) then
    update public.follows
       set status = 'accepted', responded_at = now()
     where (requester_id = me and target_id = p_target)
        or (requester_id = p_target and target_id = me);
  end if;

  return public.fiun_connection_state(me, p_target);
end;
$$;

revoke all on function public.fiun_request_follow(uuid) from public;
grant execute on function public.fiun_request_follow(uuid) to authenticated;

-- Los cambios en la lista de bloqueos llegan al instante a los demás equipos
-- de la misma cuenta.
do $$
begin
  alter publication supabase_realtime add table public.follow_blocks;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;
