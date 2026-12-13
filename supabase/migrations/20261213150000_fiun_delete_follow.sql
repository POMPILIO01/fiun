-- Fiun: eliminar definitivamente una relación vetada.
--
-- «Vetados» permite arrepentirse de una solicitud rechazada y aceptarla de
-- nuevo. Cuando esa persona ya no interesa, esta función borra cualquier fila
-- de follows entre ambos usuarios (en los dos sentidos y en cualquier estado),
-- así que la solicitud no se puede recuperar ni volver a aceptar.

create or replace function public.fiun_delete_follow(p_other uuid)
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

  delete from public.follows
   where (requester_id = me and target_id = p_other)
      or (requester_id = p_other and target_id = me);
end;
$$;

revoke all on function public.fiun_delete_follow(uuid) from public;
revoke all on function public.fiun_delete_follow(uuid) from anon;
grant execute on function public.fiun_delete_follow(uuid) to authenticated;
