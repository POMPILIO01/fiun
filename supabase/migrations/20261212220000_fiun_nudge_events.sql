-- Cada mensaje con kind = 'nudge' genera un evento en public.nudges.
-- El servicio nativo consulta esa tabla para recibir zumbidos con la app
-- cerrada o el teléfono bloqueado.
create index if not exists nudges_recipient_created_idx
  on public.nudges (recipient_id, created_at desc);

create or replace function public.fiun_create_nudge_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recipient uuid;
begin
  if new.kind <> 'nudge' then
    return new;
  end if;

  select case
           when c.direct_low = new.sender_id then c.direct_high
           else c.direct_low
         end
    into recipient
    from public.conversations c
   where c.id = new.conversation_id;

  if recipient is not null and recipient <> new.sender_id then
    insert into public.nudges (
      id,
      conversation_id,
      sender_id,
      recipient_id,
      created_at
    )
    values (
      new.id,
      new.conversation_id,
      new.sender_id,
      recipient,
      new.created_at
    )
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists fiun_messages_nudge_event on public.messages;

create trigger fiun_messages_nudge_event
after insert on public.messages
for each row
execute function public.fiun_create_nudge_event();
