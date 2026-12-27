-- ============================================================================
-- Messagerie interne dédiée Owner ↔ Gérant / Caissier par station
-- Isolation stricte : les discussions d'équipe sont privées à la station et
-- ne sont jamais mélangées avec les tickets support Owner ↔ Super admin ni les
-- conversations cash d'abonnement.
-- ============================================================================

create or replace function public.can_access_internal_station(p_station_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, extensions, pg_catalog, pg_temp
as $$
  select p_station_id is not null and auth.uid() is not null and exists (
    select 1
    from public.stations s
    where s.id = p_station_id
      and (
        s.owner_id = auth.uid()
        or exists (
          select 1
          from public.profiles p
          where p.id = auth.uid()
            and p.owner_id = s.owner_id
            and p.role in ('manager', 'cashier')
            and (
              exists (
                select 1 from public.station_memberships sm
                where sm.user_id = p.id and sm.station_id = s.id
              )
              or (
                not exists (
                  select 1 from public.station_memberships sm_any
                  where sm_any.user_id = p.id
                )
                and (
                  select count(*) from public.stations os where os.owner_id = s.owner_id
                ) <= 1
              )
            )
        )
      )
  );
$$;

create table if not exists public.internal_conversations (
  id uuid primary key default gen_random_uuid(),
  local_id text unique,
  station_id uuid not null references public.stations(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  subject text not null check (char_length(btrim(subject)) between 2 and 140),
  category text not null default 'general'
    check (category in ('general', 'operations', 'caisse', 'stock', 'equipe', 'incident')),
  priority text not null default 'normal'
    check (priority in ('normal', 'urgent')),
  status text not null default 'open'
    check (status in ('open', 'resolved', 'archived')),
  pinned boolean not null default false,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.internal_messages (
  id uuid primary key default gen_random_uuid(),
  local_id text unique,
  conversation_id uuid not null references public.internal_conversations(id) on delete cascade,
  station_id uuid not null references public.stations(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  sender_role text not null default 'owner'
    check (sender_role in ('owner', 'manager', 'cashier', 'super_admin')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  priority text not null default 'normal'
    check (priority in ('normal', 'urgent')),
  reply_to_id uuid references public.internal_messages(id) on delete set null,
  context_ref jsonb,
  read_by text[] not null default array[]::text[],
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_internal_conversations_station_last
  on public.internal_conversations(station_id, last_message_at desc);

create index if not exists idx_internal_conversations_owner
  on public.internal_conversations(owner_id, status);

create index if not exists idx_internal_messages_conversation_created
  on public.internal_messages(conversation_id, created_at asc);

create index if not exists idx_internal_messages_station
  on public.internal_messages(station_id);

-- Validation serveur : cohérence station_id / conversation_id & auteur
create or replace function public.trg_internal_message_before_write()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_catalog, pg_temp
as $$
declare
  v_station_id uuid;
  v_sender_role text;
begin
  select station_id into v_station_id
  from public.internal_conversations
  where id = new.conversation_id;

  if v_station_id is null then
    raise exception 'Conversation interne introuvable.';
  end if;

  new.station_id := v_station_id;
  new.updated_at := now();

  if tg_op = 'INSERT' then
    if new.sender_id is null and auth.uid() is not null then
      new.sender_id := auth.uid();
    end if;
    if new.sender_id is not null then
      select role into v_sender_role
      from public.profiles
      where id = new.sender_id;
      if v_sender_role in ('owner', 'manager', 'cashier', 'super_admin') then
        new.sender_role := v_sender_role;
      end if;
      if not (new.sender_id::text = any(coalesce(new.read_by, array[]::text[]))) then
        new.read_by := array_append(coalesce(new.read_by, array[]::text[]), new.sender_id::text);
      end if;
    end if;
  elsif tg_op = 'UPDATE' then
    if old.body is distinct from new.body then
      new.edited_at := now();
    end if;
    new.conversation_id := old.conversation_id;
    new.sender_id := old.sender_id;
    new.sender_role := old.sender_role;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_internal_message_before_write on public.internal_messages;
create trigger trg_internal_message_before_write
  before insert or update on public.internal_messages
  for each row execute function public.trg_internal_message_before_write();

-- Met automatiquement à jour last_message_at sur la conversation
create or replace function public.trg_internal_message_bump_conversation()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_catalog, pg_temp
as $$
begin
  update public.internal_conversations
  set last_message_at = greatest(last_message_at, new.created_at),
      updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists trg_internal_message_bump_conversation on public.internal_messages;
create trigger trg_internal_message_bump_conversation
  after insert on public.internal_messages
  for each row execute function public.trg_internal_message_bump_conversation();

-- RPC atomique : marque tous les messages d'une conversation comme lus par l'appelant
create or replace function public.mark_internal_conversation_read(p_conversation_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_catalog, pg_temp
as $$
declare
  v_station_id uuid;
  v_uid text := auth.uid()::text;
  v_updated integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise.';
  end if;

  select station_id into v_station_id
  from public.internal_conversations
  where id = p_conversation_id;

  if v_station_id is null or not public.can_access_internal_station(v_station_id) then
    raise exception 'Accès refusé à cette conversation interne.';
  end if;

  update public.internal_messages
  set read_by = array_append(read_by, v_uid),
      updated_at = now()
  where conversation_id = p_conversation_id
    and not (v_uid = any(coalesce(read_by, array[]::text[])));

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.mark_internal_conversation_read(uuid) from public;
grant execute on function public.mark_internal_conversation_read(uuid) to authenticated;

alter table public.internal_conversations enable row level security;
alter table public.internal_messages enable row level security;

drop policy if exists "internal_conversations_select" on public.internal_conversations;
create policy "internal_conversations_select" on public.internal_conversations
  for select using (public.can_access_internal_station(station_id));

drop policy if exists "internal_conversations_insert" on public.internal_conversations;
create policy "internal_conversations_insert" on public.internal_conversations
  for insert with check (
    public.can_access_internal_station(station_id)
    and exists (
      select 1 from public.stations s
      where s.id = internal_conversations.station_id
        and s.owner_id = internal_conversations.owner_id
    )
    and (created_by is null or created_by = auth.uid())
  );

drop policy if exists "internal_conversations_update" on public.internal_conversations;
create policy "internal_conversations_update" on public.internal_conversations
  for update using (public.can_access_internal_station(station_id))
  with check (public.can_access_internal_station(station_id));

drop policy if exists "internal_conversations_delete" on public.internal_conversations;
create policy "internal_conversations_delete" on public.internal_conversations
  for delete using (
    exists (
      select 1 from public.stations s
      where s.id = internal_conversations.station_id
        and s.owner_id = auth.uid()
    )
    or created_by = auth.uid()
  );

drop policy if exists "internal_messages_select" on public.internal_messages;
create policy "internal_messages_select" on public.internal_messages
  for select using (public.can_access_internal_station(station_id));

drop policy if exists "internal_messages_insert" on public.internal_messages;
create policy "internal_messages_insert" on public.internal_messages
  for insert with check (
    public.can_access_internal_station(station_id)
    and sender_id = auth.uid()
  );

drop policy if exists "internal_messages_update" on public.internal_messages;
create policy "internal_messages_update" on public.internal_messages
  for update using (
    public.can_access_internal_station(station_id)
    and sender_id = auth.uid()
  )
  with check (
    public.can_access_internal_station(station_id)
    and sender_id = auth.uid()
  );

drop policy if exists "internal_messages_delete" on public.internal_messages;
create policy "internal_messages_delete" on public.internal_messages
  for delete using (
    public.can_access_internal_station(station_id)
    and (
      sender_id = auth.uid()
      or exists (
        select 1 from public.stations s
        where s.id = internal_messages.station_id
          and s.owner_id = auth.uid()
      )
    )
  );

-- Activation Supabase Realtime (idempotent)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'internal_conversations'
    ) then
      alter publication supabase_realtime add table public.internal_conversations;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'internal_messages'
    ) then
      alter publication supabase_realtime add table public.internal_messages;
    end if;
  end if;
end;
$$;
