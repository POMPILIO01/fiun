-- Avisos push inmediatos para reacciones y respuestas en los estados.
--
-- `activity_notifications` ya guardaba una fila por cada reacción o comentario
-- sobre un estado ajeno, pero ningún trigger avisaba a la Edge Function
-- `send-push-notification`, así que el dueño del estado no recibía nada con
-- Fiun cerrada o en segundo plano.
--
-- 1. Se amplía la lista de tipos para distinguir ❤️ (love) y 😮 (wow) de 😂.
-- 2. El trigger de reacciones guarda el tipo real de cada reacción.
-- 3. Un trigger AFTER INSERT en `activity_notifications` reutiliza
--    `fiun_dispatch_push_event()` (pg_net + secreto de Vault) para llamar a la
--    Edge Function, que ya entiende la tabla `activity_notifications`.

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
      'status_comment'
    )
  );

create or replace function public.fiun_status_reaction_notification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  owner_id uuid;
  status_body text;
  notification_kind text;
begin
  select s.profile_id, coalesce(s.body, '')
    into owner_id, status_body
    from public.statuses s
   where s.id = new.status_id;

  if owner_id is null or owner_id = new.reactor_id then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.reaction is not distinct from new.reaction then
      return new;
    end if;
  end if;

  notification_kind := case new.reaction
    when 'like' then 'status_like'
    when 'love' then 'status_love'
    when 'wow' then 'status_wow'
    else 'status_funny'
  end;

  insert into public.activity_notifications (
    recipient_id,
    actor_id,
    kind,
    status_id,
    body
  )
  values (
    owner_id,
    new.reactor_id,
    notification_kind,
    new.status_id,
    status_body
  );

  return new;
end;
$$;

drop trigger if exists fiun_activity_push on public.activity_notifications;

create trigger fiun_activity_push
after insert on public.activity_notifications
for each row
execute function public.fiun_dispatch_push_event();

notify pgrst, 'reload schema';
