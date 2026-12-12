-- Выполните целиком в Supabase → SQL Editor

create table books (
  id bigserial primary key,
  owner_id uuid references auth.users(id) on delete cascade default auth.uid(), -- null = общая книга (видна всем)
  title text not null,
  author text,
  rtl boolean not null default false,
  created_at timestamptz default now()
);

create table sections (
  id bigserial primary key,
  book_id bigint not null references books(id) on delete cascade,
  position int not null,
  title text not null
);

create table passages (
  id bigserial primary key,
  book_id bigint not null references books(id) on delete cascade,
  section_id bigint not null references sections(id) on delete cascade,
  position int not null,
  text text not null
);

create table notes (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id bigint not null references books(id) on delete cascade,
  passage_id bigint not null references passages(id) on delete cascade,
  body text not null,
  created_at timestamptz default now()
);

create index on sections (book_id, position);
create index on passages (section_id, position);
create index on notes (user_id, passage_id);

alter table books    enable row level security;
alter table sections enable row level security;
alter table passages enable row level security;
alter table notes    enable row level security;

-- Книги: видны общие и свои; создавать и удалять можно только свои
create policy "books read"   on books for select using (owner_id is null or owner_id = auth.uid());
create policy "books insert" on books for insert with check (owner_id = auth.uid());
create policy "books delete" on books for delete using (owner_id = auth.uid());

-- Главы и стихи: видны, если видна книга; добавлять можно только в свою книгу
create policy "sections read"   on sections for select using (book_id in (select id from books));
create policy "sections insert" on sections for insert with check (book_id in (select id from books where owner_id = auth.uid()));
create policy "passages read"   on passages for select using (book_id in (select id from books));
create policy "passages insert" on passages for insert with check (book_id in (select id from books where owner_id = auth.uid()));

-- Заметки: только владелец
create policy "notes read"   on notes for select using (user_id = auth.uid());
create policy "notes insert" on notes for insert with check (user_id = auth.uid());
create policy "notes update" on notes for update using (user_id = auth.uid());
create policy "notes delete" on notes for delete using (user_id = auth.uid());
