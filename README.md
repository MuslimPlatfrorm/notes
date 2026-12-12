# Мои заметки к книгам

1. supabase.com → New project. В SQL Editor выполните `supabase/schema.sql`.
2. Settings → API: скопируйте Project URL и anon key в `.env.local` (по образцу `.env.local.example`).
   Там же поднимите "Max rows" до 5000 (для Библии, в ней 1189 глав).
3. `npm install && npm run dev` → http://localhost:3000
4. Зарегистрируйтесь, добавьте книгу через форму.

Общая книга для всех (например, Коран или Библия): добавьте её как обычную,
затем в SQL Editor выполните `update books set owner_id = null where id = <номер книги>;`

Формат текста: `# Название главы`, затем по одной строке на стих.
Заметки защищены Row Level Security: база не отдаёт чужие строки.
