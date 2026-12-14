-- Respuestas (citas) y reenvíos dentro del chat.
--
-- `reply_to_id` apunta al mensaje original citado. Se mantiene dentro de la
-- misma conversación y se pone a NULL si el original se elimina.
-- `forwarded` marca los mensajes copiados desde otra conversación.

alter table public.messages
  add column if not exists reply_to_id uuid references public.messages(id) on delete set null,
  add column if not exists forwarded boolean not null default false;

comment on column public.messages.reply_to_id is
  'Mensaje al que responde esta respuesta (cita).';

comment on column public.messages.forwarded is
  'Indica que el mensaje fue reenviado desde otra conversación.';

create index if not exists messages_reply_to_id_idx
  on public.messages (reply_to_id);
