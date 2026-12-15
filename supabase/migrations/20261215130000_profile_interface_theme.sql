-- Color de interfaz elegido por cada persona en Personalizar -> Interfaz.
-- Se guarda en su perfil para que sus contactos pinten el anillo y la
-- insignia de sus estados con ese mismo color.
alter table public.profiles
  add column if not exists interface_theme text;

alter table public.profiles
  drop constraint if exists profiles_interface_theme_check;

alter table public.profiles
  add constraint profiles_interface_theme_check
  check (
    interface_theme is null
    or interface_theme in (
      'azul',
      'indigo',
      'cian',
      'verde',
      'violeta',
      'fucsia',
      'naranja',
      'rojo'
    )
  );
