-- Estados con foto o vídeo (además de texto).
-- El vídeo se valida en la app a 1 minuto máximo y se guarda en el bucket
-- público "statuses".

alter table public.statuses
  add column if not exists media_type text not null default 'text';

alter table public.statuses
  add column if not exists media_duration_ms integer;

alter table public.statuses
  alter column body set default '';

-- Los estados ya publicados con imagen pasan a media_type = 'image'.
update public.statuses
set media_type = 'image'
where media_url is not null
  and media_type = 'text';

alter table public.statuses
  drop constraint if exists statuses_media_type_check;

alter table public.statuses
  add constraint statuses_media_type_check
  check (media_type in ('text', 'image', 'video'));

alter table public.statuses
  drop constraint if exists statuses_body_length;

alter table public.statuses
  add constraint statuses_body_length
  check (
    char_length(btrim(body)) <= 500
    and (
      (media_type = 'text' and char_length(btrim(body)) >= 1)
      or (media_type in ('image', 'video') and media_url is not null)
    )
  );

-- El bucket de estados acepta vídeo corto (hasta 50 MB).
update storage.buckets
set
  allowed_mime_types = array[
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/ogg',
    'video/quicktime'
  ],
  file_size_limit = 52428800
where id = 'statuses';
