-- Las solicitudes de seguimiento solo cambian mediante las funciones
-- fiun_request_follow, fiun_respond_follow y fiun_unfollow.
--
-- Sin esto, la política de UPDATE permitía que quien enviaba la solicitud
-- cambiara su estado a «accepted» por su cuenta saltándose la aceptación.

drop policy if exists follows_insert on public.follows;
drop policy if exists follows_update on public.follows;
drop policy if exists follows_delete on public.follows;

-- Solo queda lectura: cada usuario ve las filas donde participa.
-- (La política follows_select ya existe y se mantiene.)
