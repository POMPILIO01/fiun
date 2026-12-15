-- Reacciones y respuestas a estados registradas en el chat privado.
--
-- 1. `messages.kind` admite `status_reply` para las respuestas escritas en el
--    visor de estados, que llevan la vista previa del estado en `status_meta`.
-- 2. La reacción de cada persona a un estado se guarda/actualiza como un único
--    mensaje `status_reaction` en la conversación directa con el autor. Si la
--    persona cambia de emoji se actualiza ese mismo mensaje; nunca se crean
--    mensajes duplicados aunque la reacción se haya quitado y vuelto a crear.
-- 3. Al actualizarse la reacción también se dispara el aviso push (además del
--    alta inicial), para que el dueño reciba el emoji nuevo.
-- 4. `status_reactions` se publica en Realtime para refrescar los contadores
--    del visor abierto en todos los dispositivos.

alter table public.messages
  drop constraint if exists messages_kind_check;

alter table public.messages
  add constraint messages_kind_check
  check (
    kind in (
      'text',
      'image',
      'audio',
      'file',
      'nudge',
      'status_reaction',
      'status_reply'
    )
  );

create or replace function public.fiun_status_reaction_notification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner_id uuid;
  v_owner_name text;
  v_actor_name text;
  v_status_body text;
  v_status_media_type text;
  v_status_media_url text;
  v_status_background text;
  v_status_bg_color text;
  v_status_created_at timestamptz;
  v_emoji text;
  v_label text;
  v_body text;
  v_meta jsonb;
  v_conv uuid;
  v_low uuid;
  v_high uuid;
  v_existing_message uuid;
begin
  select
    s.profile_id,
    coalesce(nullif(btrim(s.body), ''), ''),
    coalesce(s.media_type, 'text'),
    coalesce(s.media_url, ''),
    coalesce(s.background, '#0b6fd1'),
    coalesce(s.bg_color, s.background, '#0b6fd1'),
    s.created_at
  into
    v_owner_id,
    v_status_body,
    v_status_media_type,
    v_status_media_url,
    v_status_background,
    v_status_bg_color,
    v_status_created_at
  from public.statuses s
  where s.id = new.status_id;

  if v_owner_id is null or v_owner_id = new.reactor_id then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.reaction is not distinct from new.reaction then
    return new;
  end if;

  if public.fiun_is_blocked(v_owner_id, new.reactor_id)
     or public.fiun_is_blocked(new.reactor_id, v_owner_id) then
    return new;
  end if;

  v_emoji := case new.reaction
    when 'like' then '👍'
    when 'love' then '❤️'
    when 'funny' then '😂'
    when 'wow' then '😮'
    else '👍'
  end;

  v_label := case new.reaction
    when 'like' then 'Me gusta'
    when 'love' then 'Me encanta'
    when 'funny' then 'Me divierte'
    when 'wow' then 'Me sorprende'
    else 'Me gusta'
  end;

  select coalesce(
           nullif(btrim(p.full_name), ''),
           nullif(btrim(p.username), ''),
           'Alguien'
         )
    into v_actor_name
    from public.profiles p
   where p.id = new.reactor_id;

  select coalesce(
           nullif(btrim(p.full_name), ''),
           nullif(btrim(p.username), ''),
           'Alguien'
         )
    into v_owner_name
    from public.profiles p
   where p.id = v_owner_id;

  v_body := 'Reaccionó a tu publicación con ' || v_emoji || ' ' || v_label;

  v_meta := jsonb_build_object(
    'statusId', new.status_id,
    'ownerId', v_owner_id,
    'ownerName', coalesce(v_owner_name, 'Alguien'),
    'actorId', new.reactor_id,
    'actorName', coalesce(v_actor_name, 'Alguien'),
    'reaction', new.reaction,
    'emoji', v_emoji,
    'label', v_label,
    'statusBody', left(v_status_body, 500),
    'statusMediaType', v_status_media_type,
    'statusMediaUrl', v_status_media_url,
    'statusBackground', v_status_background,
    'statusBgColor', v_status_bg_color,
    'statusCreatedAt', v_status_created_at
  );

  v_low := least(v_owner_id, new.reactor_id);
  v_high := greatest(v_owner_id, new.reactor_id);

  select c.id
    into v_conv
    from public.conversations c
   where c.kind = 'direct'
     and c.direct_low = v_low
     and c.direct_high = v_high
   limit 1;

  if v_conv is null then
    begin
      insert into public.conversations (
        kind,
        direct_low,
        direct_high,
        created_by
      )
      values ('direct', v_low, v_high, new.reactor_id)
      returning id into v_conv;
    exception when unique_violation then
      select c.id
        into v_conv
        from public.conversations c
       where c.kind = 'direct'
         and c.direct_low = v_low
         and c.direct_high = v_high
       limit 1;
    end;
  end if;

  if v_conv is null then
    return new;
  end if;

  insert into public.conversation_participants (conversation_id, profile_id)
  values (v_conv, v_low), (v_conv, v_high)
  on conflict do nothing;

  -- Reutiliza siempre el mensaje de reacción existente para este estado,
  -- incluso si la fila se acaba de insertar de nuevo tras un borrado previo.
  select m.id
    into v_existing_message
    from public.messages m
   where m.kind = 'status_reaction'
     and m.sender_id = new.reactor_id
     and m.conversation_id = v_conv
     and m.status_meta->>'statusId' = new.status_id::text
   order by m.created_at asc
   limit 1;

  if v_existing_message is not null then
    update public.messages
       set body = v_body,
           status_meta = v_meta,
           deleted_at = null
     where id = v_existing_message
       and (
         body is distinct from v_body
         or status_meta is distinct from v_meta
         or deleted_at is not null
       );

    update public.conversations
       set updated_at = now()
     where id = v_conv;

    return new;
  end if;

  insert into public.messages (
    conversation_id,
    sender_id,
    kind,
    body,
    status_meta
  )
  values (
    v_conv,
    new.reactor_id,
    'status_reaction',
    v_body,
    v_meta
  );

  update public.conversations
     set updated_at = now()
   where id = v_conv;

  return new;
end;
$$;

-- Si la reacción cambia, el mensaje ya existente se actualiza y también debe
-- avisarse por push al dueño del estado con el emoji nuevo.
drop trigger if exists fiun_message_reaction_push on public.messages;

create trigger fiun_message_reaction_push
after update of status_meta, body on public.messages
for each row
when (
  new.kind = 'status_reaction'
  and new.deleted_at is null
  and old.status_meta is distinct from new.status_meta
)
execute function public.fiun_dispatch_push_event();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'status_reactions'
    )
  then
    alter publication supabase_realtime add table public.status_reactions;
  end if;
end
$$;

notify pgrst, 'reload schema';
