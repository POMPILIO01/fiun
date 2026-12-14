-- Fiun: aviso al recibir una solicitud de seguimiento y restaurar la amistad
-- al desbloquear a un contacto que ya estaba conectado antes del bloqueo.
--
-- 1. `activity_notifications` admite el tipo `follow_request`. Al crear una
--    solicitud pendiente, `fiun_request_follow` guarda un aviso para el
--    destinatario; el trigger `fiun_activity_push` ya existente lo envía por
--    FCM a la Edge Function `send-push-notification` y Supabase Realtime lo
--    entrega a la app abierta.
-- 2. Al bloquear se guarda si existía una conexión aceptada y quién la había
--    iniciado. Las filas de `follows` se siguen borrando durante el bloqueo
--    (la relación queda cortada de verdad), pero al desbloquear se vuelve a
--    crear esa conexión aceptada sin que nadie tenga que seguir de nuevo.
-- 3. Las solicitudes pendientes recibidas se siguen conservando al bloquear,
--    igual que antes.

-- ---------------------------------------------------------------------------
-- 1. Nuevo tipo de aviso
-- ---------------------------------------------------------------------------

alter table public.activity_notifications
  drop constraint if exists activity_notifications_kind_check;

alter table public.activity_notifications
  add constraint activity_notifications_kind_check
  check (
    kind in (
      'status_like',
      'status_love',
      'status_funny',
      'status_wow',
      'status_comment',
      'follow_request'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Datos para restaurar la conexión aceptada al desbloquear
-- ---------------------------------------------------------------------------

alter table public.follow_blocks
  add column if not exists restore_accepted boolean not null default false;

alter table public.follow_blocks
  add column if not exists previous_requester_id uuid;

alter table public.follow_blocks
  add column if not exists previous_target_id uuid;

-- ---------------------------------------------------------------------------
-- 3. Enviar solicitud: notifica solo cuando la solicitud queda pendiente
-- ---------------------------------------------------------------------------

create or replace function public.fiun_request_follow(p_target uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  created_request boolean := false;
  result_state text;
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

  -- FOUND es true si se insertó una fila nueva o si una rechazada volvió a
  -- quedar pendiente. Si ya había una solicitud pendiente o aceptada, no se
  -- duplica el aviso.
  created_request := found;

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

  result_state := public.fiun_connection_state(me, p_target);

  if created_request and result_state = 'pending_out' then
    insert into public.activity_notifications (
      recipient_id,
      actor_id,
      kind,
      status_id,
      body
    )
    values (
      p_target,
      me,
      'follow_request',
      null,
      ''
    );
  end if;

  return result_state;
end;
$$;

revoke all on function public.fiun_request_follow(uuid) from public;
revoke all on function public.fiun_request_follow(uuid) from anon;
grant execute on function public.fiun_request_follow(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Bloquear: conserva los datos de una conexión aceptada para restaurarla
-- ---------------------------------------------------------------------------

create or replace function public.fiun_block_user(p_other uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  prev_requester uuid;
  prev_target uuid;
  had_accepted boolean := false;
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

  select f.requester_id, f.target_id
    into prev_requester, prev_target
    from public.follows f
   where (
     (f.requester_id = me and f.target_id = p_other)
     or (f.requester_id = p_other and f.target_id = me)
   )
     and f.status = 'accepted'
   order by f.responded_at desc nulls last, f.created_at desc
   limit 1;

  had_accepted := prev_requester is not null;

  insert into public.follow_blocks (
    owner_id,
    blocked_id,
    restore_accepted,
    previous_requester_id,
    previous_target_id
  )
  values (
    me,
    p_other,
    had_accepted,
    prev_requester,
    prev_target
  )
  on conflict (owner_id, blocked_id) do update
    set restore_accepted =
          public.follow_blocks.restore_accepted or excluded.restore_accepted,
        previous_requester_id = coalesce(
          public.follow_blocks.previous_requester_id,
          excluded.previous_requester_id
        ),
        previous_target_id = coalesce(
          public.follow_blocks.previous_target_id,
          excluded.previous_target_id
        );

  if had_accepted then
    -- La conexión se corta por completo mientras dure el bloqueo.
    delete from public.follows
     where (requester_id = me and target_id = p_other)
        or (requester_id = p_other and target_id = me);
  else
    -- Nunca se aceptó: se borra lo que yo envié, pero se conserva la solicitud
    -- que la otra persona me había enviado para recuperarla al desbloquear.
    delete from public.follows
     where requester_id = me
       and target_id = p_other;
  end if;
end;
$$;

revoke all on function public.fiun_block_user(uuid) from public;
revoke all on function public.fiun_block_user(uuid) from anon;
grant execute on function public.fiun_block_user(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Desbloquear: restaura la conexión aceptada si existía antes
-- ---------------------------------------------------------------------------

drop function if exists public.fiun_unblock_user(uuid);

create function public.fiun_unblock_user(p_other uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  block_row public.follow_blocks%rowtype;
  req uuid;
  tgt uuid;
  restored boolean := false;
begin
  if me is null then
    raise exception 'Necesitas iniciar sesión.';
  end if;

  if p_other is null or p_other = me then
    raise exception 'Usuario inválido.';
  end if;

  select *
    into block_row
    from public.follow_blocks
   where owner_id = me
     and blocked_id = p_other
   for update;

  if not found then
    return false;
  end if;

  delete from public.follow_blocks
   where owner_id = me
     and blocked_id = p_other;

  if coalesce(block_row.restore_accepted, false) then
    req := coalesce(block_row.previous_requester_id, me);
    tgt := coalesce(block_row.previous_target_id, p_other);

    if req = tgt then
      req := me;
      tgt := p_other;
    end if;

    insert into public.follows (
      requester_id,
      target_id,
      status,
      created_at,
      responded_at
    )
    values (req, tgt, 'accepted', now(), now())
    on conflict (requester_id, target_id) do update
      set status = 'accepted',
          responded_at = now();

    -- Si por cualquier motivo quedaba una solicitud pendiente en el otro
    -- sentido, también queda aceptada.
    update public.follows
       set status = 'accepted',
           responded_at = now()
     where (
       (requester_id = me and target_id = p_other)
       or (requester_id = p_other and target_id = me)
     )
       and status = 'pending';

    restored := true;
  end if;

  return restored;
end;
$$;

revoke all on function public.fiun_unblock_user(uuid) from public;
revoke all on function public.fiun_unblock_user(uuid) from anon;
grant execute on function public.fiun_unblock_user(uuid) to authenticated;

notify pgrst, 'reload schema';
