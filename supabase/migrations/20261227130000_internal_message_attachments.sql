-- Add photo attachments JSONB column to internal_messages and private storage bucket
-- Idempotent migration following docs/MIGRATIONS.md conventions.

alter table public.internal_messages
  add column if not exists attachments jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'internal_messages_attachments_valid'
      and conrelid = 'public.internal_messages'::regclass
  ) then
    alter table public.internal_messages
      add constraint internal_messages_attachments_valid
      check (
        jsonb_typeof(attachments) = 'array'
        and jsonb_array_length(attachments) <= 4
      );
  end if;
end $$;

-- Private storage bucket for cash discrepancy / vehicle proof photos in internal chat.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'internal-chat-media',
  'internal-chat-media',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "internal_chat_media_select" on storage.objects;
create policy "internal_chat_media_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'internal-chat-media'
    and split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_access_internal_station(split_part(name, '/', 1)::uuid)
  );

drop policy if exists "internal_chat_media_insert" on storage.objects;
create policy "internal_chat_media_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'internal-chat-media'
    and split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_access_internal_station(split_part(name, '/', 1)::uuid)
  );

drop policy if exists "internal_chat_media_delete" on storage.objects;
create policy "internal_chat_media_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'internal-chat-media'
    and split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_access_internal_station(split_part(name, '/', 1)::uuid)
  );
