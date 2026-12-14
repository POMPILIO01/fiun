-- Las reacciones a estados ya no deben aparecer en la bandeja de actividad:
-- ahora viven como mensajes `status_reaction` dentro del chat del contacto.
--
-- 1. Convierte los avisos antiguos de reacción (`status_like`, `status_love`,
--    `status_funny`, `status_wow`) en mensajes del chat directo, sin duplicar
--    los que ya se hubieran creado con el trigger nuevo.
-- 2. Después elimina esos avisos de `activity_notifications` para que el
--    contacto no aparezca dos veces (en «Actividad de estados» y en el chat).
-- 3. Los comentarios y las solicitudes de seguimiento no se tocan.

alter table public.messages disable trigger fiun_message_push;

do $$
declare
  rec record;
  v_owner_id uuid;
  v_actor_name text;
  v_owner_name text;
  v_status_body text;
  v_status_media_type text;
  v_status_media_url text;
  v_status_background text;
  v_status_bg_color text;
  v_status_created_at timestamptz;
  v_reaction text;
  v_emoji text;
  v_label text;
  v_body text;
  v_meta jsonb;
  v_conv uuid;
  v_low uuid;
  v_high uuid;
  v_existing uuid;
begin
  for rec in
    select distinct on (n.recipient_id, n.actor_id, n.status_id)
      n.id,
      n.recipient_id,
      n.actor_id,
      n.status_id,
      n.kind,
      n.created_at
    from public.activity_notifications n
    where n.kind in ('status_like', 'status_love', 'status_funny', 'status_wow')
      and n.status_id is not null
    order by n.recipient_id, n.actor_id, n.status_id, n.created_at desc
  loop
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
    where s.id = rec.status_id;

    if v_owner_id is null or v_owner_id = rec.actor_id then
      continue;
    end if;

    if public.fiun_is_blocked(v_owner_id, rec.actor_id)
       or public.fiun_is_blocked(rec.actor_id, v_owner_id) then
      continue;
    end if;

    v_reaction := case rec.kind
      when 'status_love' then 'love'
      when 'status_funny' then 'funny'
      when 'status_wow' then 'wow'
      else 'like'
    end;

    v_emoji := case v_reaction
      when 'like' then '👍'
      when 'love' then '❤️'
      when 'funny' then '😂'
      when 'wow' then '😮'
      else '👍'
    end;

    v_label := case v_reaction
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
     where p.id = rec.actor_id;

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
      'statusId', rec.status_id,
      'ownerId', v_owner_id,
      'ownerName', coalesce(v_owner_name, 'Alguien'),
      'actorId', rec.actor_id,
      'actorName', coalesce(v_actor_name, 'Alguien'),
      'reaction', v_reaction,
      'emoji', v_emoji,
      'label', v_label,
      'statusBody', left(v_status_body, 500),
      'statusMediaType', v_status_media_type,
      'statusMediaUrl', v_status_media_url,
      'statusBackground', v_status_background,
      'statusBgColor', v_status_bg_color,
      'statusCreatedAt', v_status_created_at
    );

    v_low := least(v_owner_id, rec.actor_id);
    v_high := greatest(v_owner_id, rec.actor_id);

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
          created_by,
          created_at,
          updated_at
        )
        values ('direct', v_low, v_high, rec.actor_id, rec.created_at, rec.created_at)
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
      continue;
    end if;

    insert into public.conversation_participants (conversation_id, profile_id)
    values (v_conv, v_low), (v_conv, v_high)
    on conflict do nothing;

    select m.id
      into v_existing
      from public.messages m
     where m.kind = 'status_reaction'
       and m.sender_id = rec.actor_id
       and m.conversation_id = v_conv
       and m.status_meta->>'statusId' = rec.status_id::text
     order by m.created_at desc
     limit 1;

    if v_existing is null then
      insert into public.messages (
        conversation_id,
        sender_id,
        kind,
        body,
        status_meta,
        created_at
      )
      values (
        v_conv,
        rec.actor_id,
        'status_reaction',
        v_body,
        v_meta,
        rec.created_at
      );

      update public.conversations
         set updated_at = greatest(updated_at, rec.created_at)
       where id = v_conv;
    end if;
  end loop;
end;
$$;

alter table public.messages enable trigger fiun_message_push;

delete from public.activity_notifications
 where kind in ('status_like', 'status_love', 'status_funny', 'status_wow');

notify pgrst, 'reload schema';
