-- Notificaciones de actividad sobre los estados propios.
-- Cada reacción o comentario de otra persona genera una fila que la app y el
-- servicio nativo de Android consultan para avisar al dueño del estado.

create table if not exists public.activity_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  status_id uuid references public.statuses(id) on delete cascade,
  body text not null default '',
  created_at timestamp with time zone not null default now(),
  read_at timestamp with time zone,
  constraint activity_notifications_kind_check
    check (kind in ('status_like', 'status_funny', 'status_comment'))
);

create index if not exists activity_notifications_recipient_created_idx
  on public.activity_notifications (recipient_id, created_at desc);

alter table public.activity_notifications enable row level security;

drop policy if exists activity_notifications_select on public.activity_notifications;
create policy activity_notifications_select
on public.activity_notifications
for select
to authenticated
using (recipient_id = (select auth.uid()));

drop policy if exists activity_notifications_update on public.activity_notifications;
create policy activity_notifications_update
on public.activity_notifications
for update
to authenticated
using (recipient_id = (select auth.uid()))
with check (recipient_id = (select auth.uid()));

drop policy if exists activity_notifications_delete on public.activity_notifications;
create policy activity_notifications_delete
on public.activity_notifications
for delete
to authenticated
using (recipient_id = (select auth.uid()));

create or replace function public.fiun_status_reaction_notification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  owner_id uuid;
  status_body text;
  notification_kind text;
begin
  select s.profile_id, coalesce(s.body, '')
    into owner_id, status_body
    from public.statuses s
   where s.id = new.status_id;

  if owner_id is null or owner_id = new.reactor_id then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.reaction is not distinct from new.reaction then
      return new;
    end if;
  end if;

  notification_kind := case
    when new.reaction = 'like' then 'status_like'
    else 'status_funny'
  end;

  insert into public.activity_notifications (
    recipient_id,
    actor_id,
    kind,
    status_id,
    body
  )
  values (
    owner_id,
    new.reactor_id,
    notification_kind,
    new.status_id,
    status_body
  );

  return new;
end;
$$;

drop trigger if exists fiun_status_reaction_notification
  on public.status_reactions;

create trigger fiun_status_reaction_notification
after insert or update of reaction on public.status_reactions
for each row
execute function public.fiun_status_reaction_notification();

create or replace function public.fiun_status_comment_notification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  owner_id uuid;
  status_body text;
begin
  select s.profile_id, coalesce(s.body, '')
    into owner_id, status_body
    from public.statuses s
   where s.id = new.status_id;

  if owner_id is null or owner_id = new.author_id then
    return new;
  end if;

  insert into public.activity_notifications (
    recipient_id,
    actor_id,
    kind,
    status_id,
    body
  )
  values (
    owner_id,
    new.author_id,
    'status_comment',
    new.status_id,
    new.body
  );

  return new;
end;
$$;

drop trigger if exists fiun_status_comment_notification
  on public.status_comments;

create trigger fiun_status_comment_notification
after insert on public.status_comments
for each row
execute function public.fiun_status_comment_notification();

do $$
begin
  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'activity_notifications'
  ) then
    execute 'alter publication supabase_realtime add table public.activity_notifications';
  end if;
end;
$$;
