-- Entrega instantánea en segundo plano con Firebase Cloud Messaging (FCM).
--
-- 1. Guarda un token FCM por dispositivo en public.user_push_tokens.
-- 2. Avisa a la Edge Function send-push-notification en cada INSERT de
--    public.messages y public.nudges mediante pg_net (asíncrono, no frena
--    el envío del chat).
--
-- El secreto compartido entre los triggers y la función se genera aquí mismo
-- y se guarda cifrado en Supabase Vault. No hay que configurarlo a mano.

create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- Tokens por dispositivo
-- ---------------------------------------------------------------------------

create table if not exists public.user_push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamp with time zone not null default now(),
  created_at timestamp with time zone not null default now(),
  constraint user_push_tokens_platform_check
    check (platform in ('android', 'ios', 'web'))
);

create index if not exists user_push_tokens_user_idx
  on public.user_push_tokens (user_id, updated_at desc);

alter table public.user_push_tokens enable row level security;

drop policy if exists user_push_tokens_select on public.user_push_tokens;
create policy user_push_tokens_select
on public.user_push_tokens
for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists user_push_tokens_insert on public.user_push_tokens;
create policy user_push_tokens_insert
on public.user_push_tokens
for insert
to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists user_push_tokens_update on public.user_push_tokens;
create policy user_push_tokens_update
on public.user_push_tokens
for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists user_push_tokens_delete on public.user_push_tokens;
create policy user_push_tokens_delete
on public.user_push_tokens
for delete
to authenticated
using (user_id = (select auth.uid()));

-- Registro atómico: si el mismo dispositivo cambia de cuenta, el token se
-- reasigna al usuario actual en vez de duplicarse o quedarse huérfano.
create or replace function public.fiun_register_push_token(
  p_token text,
  p_platform text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  clean_token text := btrim(coalesce(p_token, ''));
  clean_platform text := lower(btrim(coalesce(p_platform, 'android')));
begin
  if me is null then
    raise exception 'Necesitas iniciar sesión.';
  end if;

  if clean_token = '' or length(clean_token) > 4096 then
    raise exception 'Token de notificaciones inválido.';
  end if;

  if clean_platform not in ('android', 'ios', 'web') then
    raise exception 'Plataforma de notificaciones inválida.';
  end if;

  insert into public.user_push_tokens as t (
    token,
    user_id,
    platform,
    updated_at
  )
  values (clean_token, me, clean_platform, now())
  on conflict (token) do update
  set user_id = excluded.user_id,
      platform = excluded.platform,
      updated_at = now();
end;
$$;

create or replace function public.fiun_unregister_push_token(p_token text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  clean_token text := btrim(coalesce(p_token, ''));
begin
  if me is null or clean_token = '' then
    return;
  end if;

  delete from public.user_push_tokens
  where token = clean_token
    and user_id = me;
end;
$$;

revoke all on function public.fiun_register_push_token(text, text)
  from public, anon, authenticated;
revoke all on function public.fiun_unregister_push_token(text)
  from public, anon, authenticated;
grant execute on function public.fiun_register_push_token(text, text)
  to authenticated;
grant execute on function public.fiun_unregister_push_token(text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Secreto compartido con la Edge Function (guardado en Vault)
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from vault.secrets where name = 'fiun_push_webhook_secret'
  ) then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'fiun_push_webhook_secret',
      'Secreto compartido entre los triggers de Supabase y la función send-push-notification.'
    );
  end if;

  if not exists (
    select 1 from vault.secrets where name = 'fiun_push_function_url'
  ) then
    perform vault.create_secret(
      'https://wihrlboytacfkwxebwjm.supabase.co/functions/v1/send-push-notification',
      'fiun_push_function_url',
      'URL de la Edge Function que envía las notificaciones push de Fiun.'
    );
  end if;
end;
$$;

-- Solo el service_role puede validar el secreto. La Edge Function lo usa para
-- rechazar llamadas que no vengan de los triggers de la base de datos.
create or replace function public.fiun_push_webhook_valid(candidate text)
returns boolean
language sql
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from vault.decrypted_secrets
    where name = 'fiun_push_webhook_secret'
      and decrypted_secret = candidate
  );
$$;

revoke all on function public.fiun_push_webhook_valid(text)
  from public, anon, authenticated;
grant execute on function public.fiun_push_webhook_valid(text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Disparo inmediato del webhook (pg_net)
-- ---------------------------------------------------------------------------

create or replace function public.fiun_dispatch_push_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  function_url text;
  webhook_secret text;
begin
  select decrypted_secret
    into function_url
    from vault.decrypted_secrets
   where name = 'fiun_push_function_url'
   limit 1;

  select decrypted_secret
    into webhook_secret
    from vault.decrypted_secrets
   where name = 'fiun_push_webhook_secret'
   limit 1;

  if function_url is null or webhook_secret is null then
    return null;
  end if;

  perform net.http_post(
    function_url,
    jsonb_build_object(
      'type', 'INSERT',
      'table', tg_table_name,
      'schema', tg_table_schema,
      'record', to_jsonb(new)
    ),
    '{}'::jsonb,
    jsonb_build_object(
      'Content-Type', 'application/json',
      'x-fiun-webhook-secret', webhook_secret
    ),
    5000
  );

  return null;
exception
  when others then
    -- Una caída de la red o de pg_net nunca debe impedir que se guarde el
    -- mensaje o el zumbido.
    return null;
end;
$$;

drop trigger if exists fiun_message_push on public.messages;
create trigger fiun_message_push
after insert on public.messages
for each row
when (new.kind <> 'nudge' and new.deleted_at is null)
execute function public.fiun_dispatch_push_event();

drop trigger if exists fiun_nudge_push on public.nudges;
create trigger fiun_nudge_push
after insert on public.nudges
for each row
execute function public.fiun_dispatch_push_event();

-- Recarga el esquema de PostgREST para que las RPC nuevas estén disponibles
-- sin esperar al siguiente reinicio.
notify pgrst, 'reload schema';
