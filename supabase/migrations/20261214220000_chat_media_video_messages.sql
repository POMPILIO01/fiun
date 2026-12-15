-- Vídeos (y fotos) compartidos en el chat.
--
-- Los vídeos se suben al bucket público `chat_media` dentro de la carpeta del
-- usuario y se guardan en `messages` con kind = 'file' y status_meta con
-- mediaType = 'video', fileName y mimeType. El bucket admite ahora imágenes,
-- audios y vídeos habituales hasta 50 MB.

update storage.buckets
set
  allowed_mime_types = array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'audio/webm',
    'audio/ogg',
    'audio/opus',
    'audio/mp4',
    'audio/x-m4a',
    'audio/mpeg',
    'audio/aac',
    'audio/wav',
    'audio/x-wav',
    'video/mp4',
    'video/webm',
    'video/ogg',
    'video/quicktime',
    'video/3gpp',
    'video/x-matroska',
    'video/x-m4v'
  ],
  file_size_limit = 52428800
where id = 'chat_media';
