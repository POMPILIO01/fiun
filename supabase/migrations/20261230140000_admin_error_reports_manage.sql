-- Eliminación de reportes de error desde el panel de administración.
-- Solo la cuenta administradora puede borrar filas; los clientes normales
-- únicamente pueden insertar mediante fiun_report_app_error.

create or replace function public.fiun_admin_delete_error_report(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'frankeliezers@gmail.com' then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;

  if p_id is null then
    return false;
  end if;

  delete from public.app_error_reports
   where id = p_id;

  return found;
end;
$$;

revoke all on function public.fiun_admin_delete_error_report(uuid)
  from public, anon;

grant execute on function public.fiun_admin_delete_error_report(uuid)
  to authenticated;

notify pgrst, 'reload schema';
