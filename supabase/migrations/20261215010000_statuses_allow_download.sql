-- Permiso de descarga por estado. Los estados anteriores quedan compatibles
-- con descarga permitida por defecto, igual que antes de este ajuste.
alter table public.statuses
  add column if not exists allow_download boolean not null default true;

comment on column public.statuses.allow_download is
  'Si el autor permite que sus contactos descarguen este estado.';
