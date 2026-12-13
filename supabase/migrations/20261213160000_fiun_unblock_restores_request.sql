-- Fiun: al desbloquear vuelve a aparecer la solicitud pendiente.
--
-- Bloquear debe cortar la conexión, pero no debe destruir la solicitud que la
-- otra persona ya había enviado y que todavía no se aceptó. Esa fila se
-- conserva mientras dura el bloqueo (la app la oculta porque el contacto está
-- en la lista de bloqueados) y vuelve a mostrarse al desbloquear, con la opción
-- de aceptarla.
--
-- Si antes del bloqueo ya existía una conexión aceptada, se borra todo como
-- hasta ahora: el bloqueo rompe esa relación y no se puede recuperar.

create or replace function public.fiun_block_user(p_other uuid)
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

  if not exists (select 1 from public.profiles where id = p_other) then
    raise exception 'No encontramos ese usuario.';
  end if;

  insert into public.follow_blocks (owner_id, blocked_id)
  values (me, p_other)
  on conflict (owner_id, blocked_id) do nothing;

  if exists (
    select 1
    from public.follows
    where (
      (requester_id = me and target_id = p_other)
      or (requester_id = p_other and target_id = me)
    )
    and status = 'accepted'
  ) then
    -- Ya había una conexión aceptada: se rompe por completo.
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
grant execute on function public.fiun_block_user(uuid) to authenticated;
