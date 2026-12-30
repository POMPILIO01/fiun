-- Reportes automáticos de errores de la app (Android nativo, WebView y web).
--
-- Los clientes insertan mediante la RPC `fiun_report_app_error` (security
-- definer) porque un crash puede ocurrir antes de iniciar sesión. La tabla no
-- tiene políticas de lectura: solo el administrador puede leerla mediante
-- `fiun_admin_error_reports` o el service_role de Supabase.
--
-- Cada fila nueva dispara el webhook existente de push para avisar al
-- dispositivo del administrador.

create table if not exists public.app_error_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  platform text not null default 'unknown',
  source text not null default 'unknown',
  app_version text not null default '',
  device text not null default '',
  user_id uuid references public.profiles(id) on delete set null,
  message text not null,
  stack text not null default '',
  context text not null default '',
  resolved boolean not null default false
);

create index if not exists app_error_reports_created_at_idx
  on public.app_error_reports (created_at desc);

create index if not exists app_error_reports_unresolved_idx
  on public.app_error_reports (created_at desc)
  where resolved = false;

alter table public.app_error_reports enable row level security;

-- Sin políticas para anon/authenticated: solo se escribe por la RPC y se lee
-- con la función de administración o service_role.

create or replace function public.fiun_report_app_error(
  p_platform text default '',
  p_source text default '',
  p_message text default '',
  p_stack text default '',
  p_app_version text default '',
  p_device text default '',
  p_context text default '',
  p_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  clean_message text := left(btrim(coalesce(p_message, '')), 1000);
  clean_platform text := left(
    lower(btrim(coalesce(nullif(p_platform, ''), 'unknown'))),
    32
  );
  clean_source text := left(
    lower(btrim(coalesce(nullif(p_source, ''), 'unknown'))),
    48
  );
  clean_version text := left(btrim(coalesce(p_app_version, '')), 40);
  clean_device text := left(btrim(coalesce(p_device, '')), 220);
  clean_context text := left(btrim(coalesce(p_context, '')), 240);
  clean_stack text := left(coalesce(p_stack, ''), 6000);
  safe_user_id uuid;
  new_id uuid;
begin
  if clean_message = '' then
    return null;
  end if;

  -- Evita bucles de reporte o abuso: máximo 60 reportes por minuto.
  if (
    select count(*)
      from public.app_error_reports
     where created_at > now() - interval '1 minute'
  ) >= 60 then
    return null;
  end if;

  -- Deduplica el mismo error repetido en ráfaga desde el mismo dispositivo.
  if exists (
    select 1
      from public.app_error_reports
     where created_at > now() - interval '30 seconds'
       and message = clean_message
       and source = clean_source
       and app_version = clean_version
       and device = clean_device
  ) then
    return null;
  end if;

  if p_user_id is not null and exists (
    select 1 from public.profiles where id = p_user_id
  ) then
    safe_user_id := p_user_id;
  end if;

  insert into public.app_error_reports (
    platform,
    source,
    app_version,
    device,
    user_id,
    message,
    stack,
    context
  )
  values (
    clean_platform,
    clean_source,
    clean_version,
    clean_device,
    safe_user_id,
    clean_message,
    clean_stack,
    clean_context
  )
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.fiun_report_app_error(
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  uuid
) from public;

grant execute on function public.fiun_report_app_error(
  text,
  text,
  text,
  text,
  text,
  text,
  text,
  uuid
) to anon, authenticated;

-- Lectura para el panel de administración (misma cuenta que fiun-admin).
create or replace function public.fiun_admin_error_reports(
  p_limit integer default 50
)
returns table (
  id uuid,
  created_at timestamp with time zone,
  platform text,
  source text,
  app_version text,
  device text,
  user_id uuid,
  username text,
  message text,
  stack text,
  context text,
  resolved boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  safe_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'frankeliezers@gmail.com' then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;

  return query
    select
      r.id,
      r.created_at,
      r.platform,
      r.source,
      r.app_version,
      r.device,
      r.user_id,
      p.username,
      r.message,
      r.stack,
      r.context,
      r.resolved
    from public.app_error_reports r
    left join public.profiles p on p.id = r.user_id
    order by r.created_at desc
    limit safe_limit;
end;
$$;

revoke all on function public.fiun_admin_error_reports(integer)
  from public, anon;

grant execute on function public.fiun_admin_error_reports(integer)
  to authenticated;

-- Aviso push al administrador cuando entra un error nuevo. Reutiliza el
-- trigger genérico existente (pg_net + secreto de Vault).
drop trigger if exists fiun_app_error_push on public.app_error_reports;
create trigger fiun_app_error_push
after insert on public.app_error_reports
for each row
execute function public.fiun_dispatch_push_event();

notify pgrst, 'reload schema';
