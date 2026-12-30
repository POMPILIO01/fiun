-- Recibo de entrega desde el propio dispositivo cuando llega la notificación
-- push con Fiun cerrada. El token FCM identifica al dueño del dispositivo en
-- public.user_push_tokens sin depender de que el JWT de la sesión siga vigente.
create or replace function public.fiun_mark_delivered_from_device(
  p_token text,
  p_conversation uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  clean_token text := btrim(coalesce(p_token, ''));
  device_user uuid;
begin
  if clean_token = '' or length(clean_token) > 4096 or p_conversation is null then
    return false;
  end if;

  select t.user_id
    into device_user
    from public.user_push_tokens t
   where t.token = clean_token
     and t.platform = 'android'
   limit 1;

  if device_user is null then
    return false;
  end if;

  if not exists (
    select 1
      from public.conversation_participants cp
     where cp.conversation_id = p_conversation
       and cp.profile_id = device_user
  ) then
    return false;
  end if;

  update public.messages
     set delivered_at = now()
   where conversation_id = p_conversation
     and sender_id <> device_user
     and delivered_at is null
     and public.fiun_is_connected(device_user, sender_id);

  return true;
end;
$$;

revoke all on function public.fiun_mark_delivered_from_device(text, uuid)
  from public, authenticated;
grant execute on function public.fiun_mark_delivered_from_device(text, uuid)
  to anon;

notify pgrst, 'reload schema';
