-- Notas de voz dentro del chat.
-- El audio se sube al bucket público "chat_media" dentro de la carpeta del
-- usuario y el mensaje se guarda en `messages` con kind = 'audio'.

alter table public.messages
  add column if not exists attachment_duration_ms integer;

alter table public.messages
  drop constraint if exists messages_attachment_duration_check;

alter table public.messages
  add constraint messages_attachment_duration_check
  check (
    attachment_duration_ms is null
    or attachment_duration_ms between 0 and 600000
  );

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'chat_media',
  'chat_media',
  true,
  20971520,
  array[
    'audio/webm',
    'audio/ogg',
    'audio/opus',
    'audio/mp4',
    'audio/x-m4a',
    'audio/mpeg',
    'audio/aac',
    'audio/wav',
    'audio/x-wav'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Las políticas de Storage incluyen ahora también las notas de voz.
drop policy if exists fiun_media_read on storage.objects;
create policy fiun_media_read
on storage.objects
for select
to public
using (
  bucket_id = any (
    array['avatars'::text, 'statuses'::text, 'stores'::text, 'chat_media'::text]
  )
);

drop policy if exists fiun_media_insert on storage.objects;
create policy fiun_media_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = any (
    array['avatars'::text, 'statuses'::text, 'stores'::text, 'chat_media'::text]
  )
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists fiun_media_update on storage.objects;
create policy fiun_media_update
on storage.objects
for update
to authenticated
using (
  bucket_id = any (
    array['avatars'::text, 'statuses'::text, 'stores'::text, 'chat_media'::text]
  )
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = any (
    array['avatars'::text, 'statuses'::text, 'stores'::text, 'chat_media'::text]
  )
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists fiun_media_delete on storage.objects;
create policy fiun_media_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = any (
    array['avatars'::text, 'statuses'::text, 'stores'::text, 'chat_media'::text]
  )
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
