-- Optional delta after supabase/schema.sql and supabase/pdf.sql.
-- Review existing custom policies and back up first. No visibility changes to storage buckets.
begin;
alter table public.books add column if not exists series text,
  add column if not exists part integer, add column if not exists cover_path text;
alter table public.highlights add column if not exists title text;
alter table public.page_notes add column if not exists title text;
create table if not exists public.bookmarks (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id bigint not null references public.books(id) on delete cascade,
  passage_id bigint references public.passages(id) on delete cascade,
  page int check (page > 0),
  label text, group_name text, created_at timestamptz not null default now()
);
alter table public.bookmarks enable row level security;
alter table public.notes enable row level security;
alter table public.page_notes enable row level security;
alter table public.highlights enable row level security;
revoke all on public.bookmarks, public.notes, public.page_notes, public.highlights from anon;
grant select,insert,update,delete on public.bookmarks to authenticated;
do $$
declare seq text;
begin
  seq := pg_get_serial_sequence('public.bookmarks','id');
  if seq is not null then execute format('grant usage,select on sequence %s to authenticated',seq); end if;
end $$;
drop policy if exists reader_bookmarks_owner on public.bookmarks;
create policy reader_bookmarks_owner on public.bookmarks for all to authenticated
  using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
-- Restrictive policies apply even if a separate permissive policy exists.
do $$
declare t text;
begin
  foreach t in array array['notes','page_notes','highlights','bookmarks'] loop
    execute format('drop policy if exists reader_private on public.%I',t);
    execute format('create policy reader_private on public.%I as restrictive for all
      using (user_id=(select auth.uid()))
      with check (user_id=(select auth.uid()) and book_id in (select id from public.books))',t);
  end loop;
end $$;
drop policy if exists reader_link on public.notes;
create policy reader_link on public.notes as restrictive for all using(true)
  with check (exists(select 1 from public.passages p where p.id=notes.passage_id and p.book_id=notes.book_id));
drop policy if exists reader_link on public.page_notes;
create policy reader_link on public.page_notes as restrictive for all using(true)
  with check (highlight_id is null or exists(select 1 from public.highlights h where h.id=page_notes.highlight_id
    and h.book_id=page_notes.book_id and h.page=page_notes.page and h.user_id=(select auth.uid())));
drop policy if exists reader_link on public.bookmarks;
create policy reader_link on public.bookmarks as restrictive for all using(true)
  with check (passage_id is null or exists(select 1 from public.passages p where p.id::text=bookmarks.passage_id::text
    and p.book_id=bookmarks.book_id));
create index if not exists reader_notes_book on public.notes(user_id,book_id,id);
create index if not exists reader_highlights_book on public.highlights(user_id,book_id,id);
create index if not exists reader_page_notes_book on public.page_notes(user_id,book_id,id);
create index if not exists reader_bookmarks_list on public.bookmarks(user_id,id);
commit;
