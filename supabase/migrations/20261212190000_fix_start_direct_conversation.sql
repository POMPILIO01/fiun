-- Corrige el error al pulsar el icono de mensaje de un usuario.
--
-- Causa: start_direct_conversation insertaba en conversations con
-- created_by = auth.uid(), pero si el perfil público de alguno de los dos
-- usuarios no existía, la clave foránea fallaba con un 409 y la app mostraba
-- el error crudo de Postgres.
--
-- Solución: reparar los perfiles que falten a partir de auth.users antes de
-- crear la conversación y devolver un mensaje claro si la cuenta ya no existe.

insert into public.profiles (id, username, full_name, email, status)
select u.id,
       null,
       coalesce(
         nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
         nullif(btrim(u.raw_user_meta_data->>'name'), ''),
         split_part(coalesce(u.email, ''), '@', 1)
       ),
       lower(btrim(u.email)),
       'online'
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

create or replace function public.start_direct_conversation(other_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  me uuid := auth.uid();
  low uuid;
  high uuid;
  conv uuid;
begin
  if me is null then
    raise exception 'Necesitas iniciar sesión.';
  end if;

  if other_id is null or other_id = me then
    raise exception 'Contacto inválido.';
  end if;

  insert into public.profiles (id, username, full_name, email, status)
  select u.id,
         null,
         coalesce(
           nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
           nullif(btrim(u.raw_user_meta_data->>'name'), ''),
           split_part(coalesce(u.email, ''), '@', 1)
         ),
         lower(btrim(u.email)),
         'online'
  from auth.users u
  where u.id in (me, other_id)
  on conflict (id) do nothing;

  if not exists (select 1 from public.profiles where id = me)
     or not exists (select 1 from public.profiles where id = other_id) then
    raise exception 'No encontramos el perfil de uno de los usuarios. Vuelve a iniciar sesión.';
  end if;

  low := least(me, other_id);
  high := greatest(me, other_id);

  select c.id into conv
  from public.conversations c
  where c.kind = 'direct'
    and c.direct_low = low
    and c.direct_high = high;

  if conv is null then
    begin
      insert into public.conversations (kind, direct_low, direct_high, created_by)
      values ('direct', low, high, me)
      returning id into conv;
    exception when unique_violation then
      select c.id into conv
      from public.conversations c
      where c.kind = 'direct'
        and c.direct_low = low
        and c.direct_high = high;
    end;
  end if;

  insert into public.conversation_participants (conversation_id, profile_id)
  values (conv, low), (conv, high)
  on conflict do nothing;

  return conv;
end;
$function$;
