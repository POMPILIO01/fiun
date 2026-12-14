-- Metadatos opcionales del estado (ubicación y música) para el visor estilo
-- WhatsApp, y reacciones rápidas adicionales (❤️ y 😮) además de 👍 y 😂.

alter table public.statuses
  add column if not exists location text,
  add column if not exists music text;

alter table public.statuses
  drop constraint if exists statuses_location_length,
  add constraint statuses_location_length
    check (location is null or char_length(btrim(location)) <= 80),
  drop constraint if exists statuses_music_length,
  add constraint statuses_music_length
    check (music is null or char_length(btrim(music)) <= 120);

alter table public.status_reactions
  drop constraint if exists status_reactions_reaction_check;

alter table public.status_reactions
  add constraint status_reactions_reaction_check
  check (reaction = any (array['like', 'love', 'funny', 'wow']));
