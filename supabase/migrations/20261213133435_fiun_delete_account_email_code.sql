-- Código de correo para eliminar la cuenta.
--
-- Supabase Auth envía un código de verificación al correo del usuario cuando el
-- cliente llama a `supabase.auth.reauthenticate()`. Ese código se guarda en
-- `auth.users.reauthentication_token` como SHA-224 de (correo + código).
--
-- Esta función permite que la Edge Function de eliminación compruebe el código
-- con la clave de servicio. No se expone a `anon` ni a `authenticated`.

create table if not exists public.fiun_delete_code_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  attempts integer not null default 0,
  last_attempt_at timestamptz not null default now()
);

alter table public.fiun_delete_code_attempts enable row level security;

revoke all on table public.fiun_delete_code_attempts from public, anon, authenticated;
grant all on table public.fiun_delete_code_attempts to service_role;

create or replace function public.fiun_verify_delete_code(
  p_user_id uuid,
  p_code text
)
returns boolean
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_email text;
  v_token text;
  v_sent_at timestamptz;
  v_attempts integer := 0;
  v_last_attempt timestamptz;
  v_hash text;
begin
  -- Supabase permite códigos de 6 a 10 dígitos según la configuración del
  -- proyecto. Se acepta el que llegue al correo.
  if p_user_id is null or p_code is null or p_code !~ '^[0-9]{6,10}$' then
    return false;
  end if;

  select lower(email), reauthentication_token, reauthentication_sent_at
    into v_email, v_token, v_sent_at
  from auth.users
  where id = p_user_id;

  if v_email is null or v_token is null or v_token = '' or v_sent_at is null then
    return false;
  end if;

  -- El OTP de Supabase caduca en una hora por defecto para estas acciones.
  if v_sent_at < now() - interval '1 hour' then
    return false;
  end if;

  select attempts, last_attempt_at
    into v_attempts, v_last_attempt
  from public.fiun_delete_code_attempts
  where user_id = p_user_id;

  if v_last_attempt is not null
     and v_last_attempt > now() - interval '15 minutes'
     and v_attempts >= 5 then
    return false;
  end if;

  if v_last_attempt is null or v_last_attempt <= now() - interval '15 minutes' then
    v_attempts := 0;
  end if;

  v_hash := encode(extensions.digest(v_email || p_code, 'sha224'), 'hex');

  if v_hash = v_token then
    delete from public.fiun_delete_code_attempts where user_id = p_user_id;

    -- El código es de un solo uso: se invalida en cuanto se acepta. GoTrue
    -- espera una cadena vacía (no NULL) en reauthentication_token.
    update auth.users
    set reauthentication_token = '',
        reauthentication_sent_at = null
    where id = p_user_id;

    return true;
  end if;

  insert into public.fiun_delete_code_attempts (user_id, attempts, last_attempt_at)
  values (p_user_id, v_attempts + 1, now())
  on conflict (user_id) do update
    set attempts = excluded.attempts,
        last_attempt_at = excluded.last_attempt_at;

  return false;
end;
$$;

revoke all on function public.fiun_verify_delete_code(uuid, text)
  from public, anon, authenticated;
grant execute on function public.fiun_verify_delete_code(uuid, text)
  to service_role;
