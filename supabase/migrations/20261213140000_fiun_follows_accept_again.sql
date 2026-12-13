-- Vuelve a aceptar una solicitud previamente rechazada.
--
-- El cliente solo puede aceptar solicitudes 'pending' con
-- fiun_respond_follow. Cuando alguien se arrepiente de haber rechazado una
-- solicitud, esta función permite a la persona que la recibió reabrirla y
-- aceptarla sin esperar a que la otra vuelva a solicitarla.

create or replace function public.fiun_accept_follow(p_other uuid)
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

  if p_other is null or p_other = me then
    raise exception 'Usuario inválido.';
  end if;

  update public.follows
     set status = 'accepted', responded_at = now()
   where requester_id = p_other
     and target_id = me
     and status = 'rejected';

  if not found then
    raise exception 'Esa solicitud ya no está disponible.';
  end if;

  -- Si además había una solicitud pendiente mía hacia esa persona, queda
  -- aceptada en ambos sentidos.
  update public.follows
     set status = 'accepted', responded_at = now()
   where requester_id = me
     and target_id = p_other
     and status = 'pending';

  return 'accepted';
end;
$$;

revoke all on function public.fiun_accept_follow(uuid) from public;
revoke all on function public.fiun_accept_follow(uuid) from anon;
grant execute on function public.fiun_accept_follow(uuid) to authenticated;
