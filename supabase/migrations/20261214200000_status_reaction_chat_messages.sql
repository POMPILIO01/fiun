-- Reacciones a estados registradas en el chat, al estilo de WhatsApp.
--
-- 1. `messages.kind` admite `status_reaction` y se añade `status_meta` (jsonb)
--    con la instantánea de la publicación y los datos de la reacción.
-- 2. Cuando alguien reacciona al estado de otra persona, el trigger
--    `fiun_status_reaction_notification` crea (o reutiliza) la conversación
--    directa entre ambos y guarda allí el mensaje
--    «Reaccionó a tu publicación con 😂 Me divierte».
-- 3. El aviso al dueño del estado sale del trigger normal de `messages`
--    (`fiun_message_push` → `send-push-notification`), así que llega una sola
--    notificación push con el nombre de quien reaccionó y ese mismo texto.
--    Ya no se inserta una fila duplicada en `activity_notifications` para las
--    reacciones; los comentarios y las solicitudes de seguimiento siguen
--    usando esa tabla como antes.
-- 4. Si la persona cambia su reacción, se actualiza el mensaje ya registrado
--    en el chat en lugar de llenar la conversación de mensajes repetidos.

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
      'status_reaction'
    )
  );

alter table public.messages
  add column if not exists status_meta jsonb;

comment on column public.messages.status_meta is
  'Instantánea de la publicación y de la reacción cuando kind = status_reaction.';

create index if not exists messages_status_reaction_idx
  on public.messages (sender_id, (status_meta->>'statusId'))
  where kind = 'status_reaction';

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

  if tg_op = 'UPDATE' then
    select m.id
      into v_existing_message
      from public.messages m
     where m.kind = 'status_reaction'
       and m.sender_id = new.reactor_id
       and m.conversation_id = v_conv
       and m.status_meta->>'statusId' = new.status_id::text
     order by m.created_at desc
     limit 1;

    if v_existing_message is not null then
      update public.messages
         set body = v_body,
             status_meta = v_meta
       where id = v_existing_message;

      return new;
    end if;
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

notify pgrst, 'reload schema';
