-- Restaura los permisos de tabla de profiles para que los clientes
-- autenticados puedan leer y actualizar su propio perfil (RLS sigue
-- limitando las filas y columnas editables).
grant select, update on table public.profiles to authenticated;
grant select on table public.profiles to anon;
notify pgrst, 'reload schema';
