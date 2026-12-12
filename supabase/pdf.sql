-- Выполните в Supabase → SQL Editor (после schema.sql)
alter table books add column if not exists pdf_path text;

create table highlights (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id bigint not null references books(id) on delete cascade,
  page int not null,
  rects jsonb not null,
  text text,
  color text not null default '#ffe14d',
  created_at timestamptz default now()
);

create table page_notes (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id bigint not null references books(id) on delete cascade,
  page int not null,
  highlight_id bigint references highlights(id) on delete cascade,
  body text not null,
  created_at timestamptz default now()
);

create index on highlights (book_id, page);
create index on page_notes (book_id, page);

alter table highlights enable row level security;
alter table page_notes enable row level security;
create policy "own highlights" on highlights for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own page notes" on page_notes for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on highlights, page_notes to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Приватное хранилище для PDF: у каждого пользователя своя папка
insert into storage.buckets (id, name, public) values ('pdfs', 'pdfs', false) on conflict do nothing;
create policy "pdf read own"   on storage.objects for select using (bucket_id = 'pdfs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "pdf upload own" on storage.objects for insert with check (bucket_id = 'pdfs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "pdf delete own" on storage.objects for delete using (bucket_id = 'pdfs' and (storage.foldername(name))[1] = auth.uid()::text);
