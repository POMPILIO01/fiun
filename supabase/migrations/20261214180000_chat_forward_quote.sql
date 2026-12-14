-- Contexto de la cita en mensajes reenviados.
--
-- Cuando se reenvía una respuesta citada, la copia vive en otra conversación y
-- el `reply_to_id` original no se puede reutilizar. Guardamos una copia ligera
-- de la cita (texto, tipo, autor y archivo) para que tanto quien envía como
-- quien recibe puedan ver el contexto de lo reenviado.

alter table public.messages
  add column if not exists forward_quote jsonb;

comment on column public.messages.forward_quote is
  'Cita del mensaje original cuando se reenvía una respuesta (autor, texto, tipo y archivo).';
