-- Realtime con RLS necesita la fila antigua completa para poder evaluar la
-- política SELECT en eventos UPDATE de `messages` (por ejemplo cuando el otro
-- dispositivo marca `delivered_at` o `read_at`). Sin esto, los recibos no
-- llegan al remitente y los checks no cambian de gris a azul/verde en vivo.
alter table public.messages replica identity full;
