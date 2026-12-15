-- Conserva la imagen original completa ademas del recorte visible (avatar/banner).
alter table public.profiles
  add column if not exists avatar_original_url text,
  add column if not exists banner_original_url text;

-- Los permisos por columna de profiles son explicitos: hay que incluirlos.
grant select (avatar_original_url, banner_original_url),
      update (avatar_original_url, banner_original_url)
  on public.profiles to authenticated;

grant insert (avatar_original_url, banner_original_url),
      references (avatar_original_url, banner_original_url)
  on public.profiles to authenticated, anon, service_role;

grant select (avatar_original_url, banner_original_url),
      update (avatar_original_url, banner_original_url),
      insert (avatar_original_url, banner_original_url),
      references (avatar_original_url, banner_original_url)
  on public.profiles to service_role;
