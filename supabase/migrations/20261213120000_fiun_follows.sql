-- Fiun: solicitudes de seguimiento con aceptación.
--
-- Antes cualquier usuario podía agregar a otro a su lista sin permiso, ver sus
-- estados y enviarle zumbidos. Ahora:
--   * Seguir a alguien crea una solicitud pendiente.
--   * Solo cuando la otra persona acepta hay chat normal, zumbidos y estados.
--   * Mientras no acepte, los mensajes que recibe quedan en «Vetado» y el
--     remitente nunca ve confirmaciones de entrega ni de lectura.

create table if not exists public.follows (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint follows_not_self check (requester_id <> target_id),
  constraint follows_unique_pair unique (requester_id, target_id)
);

create index if not exists follows_target_idx
  on public.follows (target_id, status);
create index if not exists follows_requester_idx
  on public.follows (requester_id, status);

alter table public.follows enable row level security;

drop policy if exists follows_select on public.follows;
create policy follows_select on public.follows
  for select to authenticated
  using (requester_id = auth.uid() or target_id = auth.uid());

drop policy if exists follows_insert on public.follows;
create policy follows_insert on public.follows
  for insert to authenticated
  with check (requester_id = auth.uid() and target_id <> auth.uid());

drop policy if exists follows_update on public.follows;
create policy follows_update on public.follows
  for update to authenticated
  using (requester_id = auth.uid() or target_id = auth.uid())
  with check (requester_id = auth.uid() or target_id = auth.uid());

drop policy if exists follows_delete on public.follows;
create policy follows_delete on public.follows
  for delete to authenticated
  using (requester_id = auth.uid() or target_id = auth.uid());

-- Conexión aceptada entre dos personas (en cualquier dirección).
create or replace function public.fiun_is_connected(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    a is not null
    and b is not null
    and a <> b
    and exists (
      select 1
      from public.follows f
      where f.status = 'accepted'
        and (
          (f.requester_id = a and f.target_id = b)
          or (f.requester_id = b and f.target_id = a)
        )
    ),
    false
  );
$$;

create or replace function public.fiun_connection_state(me uuid, other uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when me is null or other is null or me = other then 'self'
    when exists (
      select 1 from public.follows f
      where f.status = 'accepted'
        and (
          (f.requester_id = me and f.target_id = other)
          or (f.requester_id = other and f.target_id = me)
        )
    ) then 'accepted'
    when exists (
      select 1 from public.follows f
      where f.status = 'pending'
        and f.requester_id = me and f.target_id = other
    ) then 'pending_out'
    when exists (
      select 1 from public.follows f
      where f.status = 'pending'
        and f.requester_id = other and f.target_id = me
    ) then 'pending_in'
    when exists (
      select 1 from public.follows f
      where (f.requester_id = me and f.target_id = other)
         or (f.requester_id = other and f.target_id = me)
    ) then 'rejected'
    else 'none'
  end;
$$;

revoke all on function public.fiun_is_connected(uuid, uuid) from public;
revoke all on function public.fiun_connection_state(uuid, uuid) from public;
grant execute on function public.fiun_is_connected(uuid, uuid) to authenticated;
grant execute on function public.fiun_connection_state(uuid, uuid) to authenticated;

-- Envío de solicitud. Si la otra persona ya te había solicitado, se acepta
-- automáticamente en ambos sentidos.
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

-- Aceptar o rechazar una solicitud recibida.
create or replace function public.fiun_respond_follow(
  p_request uuid,
  p_accept boolean
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  other uuid;
begin
  if me is null then
    raise exception 'Necesitas iniciar sesión.';
  end if;

  select f.requester_id
    into other
    from public.follows f
   where f.id = p_request
     and f.target_id = me
     and f.status = 'pending';

  if other is null then
    raise exception 'Esa solicitud ya no está disponible.';
  end if;

  if coalesce(p_accept, false) then
    update public.follows
       set status = 'accepted', responded_at = now()
     where id = p_request;

    update public.follows
       set status = 'accepted', responded_at = now()
     where requester_id = me
       and target_id = other
       and status = 'pending';

    return 'accepted';
  end if;

  update public.follows
     set status = 'rejected', responded_at = now()
   where id = p_request;

  return 'rejected';
end;
$$;

-- Dejar de seguir / romper la conexión en ambos sentidos.
create or replace function public.fiun_unfollow(p_other uuid)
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

  delete from public.follows
   where (requester_id = me and target_id = p_other)
      or (requester_id = p_other and target_id = me and status = 'accepted');
end;
$$;

revoke all on function public.fiun_request_follow(uuid) from public;
revoke all on function public.fiun_respond_follow(uuid, boolean) from public;
revoke all on function public.fiun_unfollow(uuid) from public;
grant execute on function public.fiun_request_follow(uuid) to authenticated;
grant execute on function public.fiun_respond_follow(uuid, boolean) to authenticated;
grant execute on function public.fiun_unfollow(uuid) to authenticated;

-- Persona con la que habla el usuario en una conversación directa.
create or replace function public.fiun_message_peer(cid uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when c.kind = 'direct' then
      case
        when c.direct_low = auth.uid() then c.direct_high
        else c.direct_low
      end
    else null
  end
  from public.conversations c
  where c.id = cid;
$$;

revoke all on function public.fiun_message_peer(uuid) from public;
grant execute on function public.fiun_message_peer(uuid) to authenticated;

-- Los estados solo se ven entre personas conectadas (o el propio autor).
drop policy if exists statuses_select on public.statuses;
create policy statuses_select on public.statuses
  for select to authenticated
  using (
    profile_id = auth.uid()
    or (
      expires_at > now()
      and public.fiun_is_connected(auth.uid(), profile_id)
    )
  );

-- Un zumbido solo se permite entre personas conectadas.
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_conversation_member(conversation_id)
    and (
      kind <> 'nudge'
      or public.fiun_message_peer(conversation_id) is null
      or public.fiun_is_connected(
        auth.uid(),
        public.fiun_message_peer(conversation_id)
      )
    )
  );

drop policy if exists nudges_insert on public.nudges;
create policy nudges_insert on public.nudges
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_conversation_member(conversation_id)
    and recipient_id <> auth.uid()
    and public.fiun_is_connected(sender_id, recipient_id)
  );

-- Los recibos solo se generan para remitentes conectados. Así, a quien no fue
-- aceptado nunca le aparece «Recibido» ni «Leído».
create or replace function public.mark_conversation_read(target uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_conversation_member(target) then
    raise exception 'No tienes acceso a esta conversación.';
  end if;

  update public.messages
     set delivered_at = coalesce(delivered_at, now()),
         read_at = now()
   where conversation_id = target
     and sender_id <> auth.uid()
     and read_at is null
     and public.fiun_is_connected(auth.uid(), sender_id);
end;
$$;

create or replace function public.mark_conversation_delivered(target uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_conversation_member(target) then
    raise exception 'No tienes acceso a esta conversación.';
  end if;

  update public.messages
     set delivered_at = now()
   where conversation_id = target
     and sender_id <> auth.uid()
     and delivered_at is null
     and public.fiun_is_connected(auth.uid(), sender_id);
end;
$$;

-- Conversaciones y contactos existentes quedan aprobados para no romper los
-- chats que ya funcionaban antes de este cambio.
insert into public.follows (
  requester_id,
  target_id,
  status,
  created_at,
  responded_at
)
select c.owner_id, c.contact_id, 'accepted', c.created_at, c.created_at
from public.contacts c
where c.owner_id <> c.contact_id
on conflict (requester_id, target_id) do nothing;

insert into public.follows (
  requester_id,
  target_id,
  status,
  created_at,
  responded_at
)
select c.direct_low, c.direct_high, 'accepted', c.created_at, c.created_at
from public.conversations c
where c.kind = 'direct'
  and c.direct_low is not null
  and c.direct_high is not null
  and exists (
    select 1 from public.messages m where m.conversation_id = c.id
  )
on conflict (requester_id, target_id) do nothing;

-- Realtime para que el aviso de solicitud y la aceptación lleguen al instante.
do $$
begin
  alter publication supabase_realtime add table public.follows;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;
