-- Color/degradado elegido por el autor para el estado.
-- Se guarda como valor CSS (hex o linear-gradient) para reproducir el fondo
-- exacto en el carrusel y en el visor a pantalla completa.

alter table public.statuses
  add column if not exists bg_color text not null default '#0b6fd1';

-- Los estados antiguos heredan el color de fondo que ya tenían.
update public.statuses
set bg_color = background
where bg_color = '#0b6fd1'
  and background is not null
  and background <> '#0b6fd1';

alter table public.statuses
  drop constraint if exists statuses_bg_color_length;

alter table public.statuses
  add constraint statuses_bg_color_length
  check (char_length(bg_color) between 1 and 400);
