'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../lib/supabase';

const DOMAIN = 'users.notes-site.app';
const toEmail = (nick) => `${nick.trim().toLowerCase()}@${DOMAIN}`;
const validNick = (nick) => /^[a-zA-Z0-9_]{3,20}$/.test(nick.trim());

// "# Название главы" начинает новую главу, каждая непустая строка — один стих/абзац
function parse(text) {
  const sections = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('# ')) {
      cur = { title: line.slice(2).trim(), passages: [] };
      sections.push(cur);
      continue;
    }
    if (!cur) { cur = { title: 'Текст', passages: [] }; sections.push(cur); }
    cur.passages.push(line);
  }
  return sections.filter((s) => s.passages.length);
}
const coverHue = (s) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

async function makeCover(file) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const page = await doc.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 400 / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  doc.destroy();
  return new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.8));
}

const coverUrl = (path) => supabase.storage.from('covers').getPublicUrl(path).data.publicUrl;

function groupBooks(list) {
  const map = new Map();
  const out = [];
  for (const b of list) {
    if (!b.series) { out.push({ type: 'book', book: b }); continue; }
    let g = map.get(b.series);
    if (!g) { g = { type: 'series', name: b.series, parts: [] }; map.set(b.series, g); out.push(g); }
    g.parts.push(b);
  }
  out.forEach((g) => g.type === 'series' && g.parts.sort((a, b) => (a.part ?? 0) - (b.part ?? 0)));
  return out;
}

export default function Home() {
  const [session, setSession] = useState(null);
  const [books, setBooks] = useState([]);
  const [nick, setNick] = useState('');
  const [password, setPassword] = useState('');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [rtl, setRtl] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [pdfFile, setPdfFile] = useState(null);
  const [info, setInfo] = useState('');
  const [bms, setBms] = useState([]);
  const [openSeries, setOpenSeries] = useState(null);
  const [q, setQ] = useState('');
  const [bmOpen, setBmOpen] = useState(false);
  const [bmBook, setBmBook] = useState('');
  const [bmPage, setBmPage] = useState('');
  const [bmLabel, setBmLabel] = useState('');
  const [bmGroup, setBmGroup] = useState('');
  const [notes, setNotes] = useState([]);

  async function loadNotes() {
  if (!session) return setNotes([]);
  const { data } = await supabase
    .from('highlights')
    .select('id, book_id, page, text, title, color, created_at')
    .order('created_at', { ascending: false });
  setNotes(data || []);
  }
useEffect(() => { loadNotes(); }, [session]);
  async function addBm(e) {
  e.preventDefault();
  if (!bmBook) return setMsg('Выберите книгу для закладки.');
  const { error } = await supabase.from('bookmarks').insert({
    book_id: Number(bmBook),
    page: bmPage ? Number(bmPage) : null,
    label: bmLabel.trim() || null,
    group_name: bmGroup.trim() || null,
  });
  if (error) return setMsg(error.message);
  setMsg('');
  setBmPage(''); setBmLabel('');
  setBmOpen(false);
  loadBms();
}
  async function loadBms() {
    if (!session) return setBms([]);
    const { data } = await supabase.from('bookmarks').select('*').order('created_at', { ascending: false });
  setBms(data || []);
}
useEffect(() => { loadBms(); }, [session]);

async function removeBm(id) {
  await supabase.from('bookmarks').delete().eq('id', id);
  loadBms();
}

async function moveBm(m) {
  const g = prompt('Группа (пусто = без группы):', m.group_name || '');
  if (g === null) return;
  await supabase.from('bookmarks').update({ group_name: g.trim() || null }).eq('id', m.id);
  loadBms();
}

const bmHref = (m) => {
  const b = books.find((x) => x.id === m.book_id);
  if (b?.pdf_path) return `/pdf/${m.book_id}?page=${m.page || 1}`;
  return `/book/${m.book_id}${m.passage_id ? `#p-${m.passage_id}` : ''}`;
};

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => { loadBooks(); }, [session]);

  async function loadBooks() {
    const { data } = await supabase.from('books').select('*').order('title');
    setBooks(data || []);
  }

  async function auth(kind) {
  setMsg('');
  if (!validNick(nick)) return setMsg('Никнейм: 3–20 символов, латиница, цифры и _.');
  if (password.length < 8) return setMsg('Пароль: минимум 8 символов.');
  const email = toEmail(nick);
  const { error } = kind === 'in'
    ? await supabase.auth.signInWithPassword({ email, password })
    : await supabase.auth.signUp({ email, password, options: { data: { nickname: nick.trim() } } });
  if (!error) return;
  if (error.message.includes('Invalid login')) setMsg('Неверный никнейм или пароль.');
  else if (error.message.includes('already registered')) setMsg('Этот никнейм занят.');
  else setMsg(error.message);
}

  async function onFile(e) {
  const f = e.target.files?.[0];
  if (!f) return;
  setMsg(''); setInfo('');
  const isPdf = /\.pdf$/i.test(f.name);
  if (f.size > (isPdf ? 50 : 5) * 1024 * 1024) return setMsg(isPdf ? 'PDF больше 50 МБ.' : 'Файл больше 5 МБ.');
  if (!title) setTitle(f.name.replace(/\.(txt|pdf)$/i, ''));
  if (isPdf) { setPdfFile(f); setText(''); setInfo('PDF выбран: ' + f.name); }
  else { setPdfFile(null); setText(await f.text()); }
}

 async function addBook(e) {
  e.preventDefault();

  // ---- PDF ----
  if (pdfFile) {
    setBusy(true); setMsg('');
    const path = `${session.user.id}/${crypto.randomUUID()}.pdf`;
    const up = await supabase.storage.from('pdfs').upload(path, pdfFile, { contentType: 'application/pdf' });
    if (up.error) { setMsg(up.error.message); setBusy(false); return; }

    // обложка: если не получилась, книга всё равно добавится
    let cover_path = null;
    try {
      const blob = await makeCover(pdfFile);
      const cp = `${session.user.id}/${crypto.randomUUID()}.jpg`;
      const cu = await supabase.storage.from('covers').upload(cp, blob, { contentType: 'image/jpeg' });
      if (!cu.error) cover_path = cp;
    } catch (err) { console.warn('cover failed', err); }

    const ins = await supabase.from('books')
      .insert({ title, author: author || null, pdf_path: path, cover_path }).select().single();
    if (ins.error) {
      await supabase.storage.from('pdfs').remove([path]);
      if (cover_path) await supabase.storage.from('covers').remove([cover_path]);
      setMsg(ins.error.message);
    } else {
      setTitle(''); setAuthor(''); setPdfFile(null); setInfo(''); loadBooks();
    }
    
    setBusy(false);
    return;
  }

  // ---- Текст ----
  setBusy(true); setMsg('');
  let book = null;
  try {
    const secs = parse(text);
    if (!secs.length) throw new Error('Текст пустой.');
    const r1 = await supabase.from('books').insert({ title, author: author || null, rtl }).select().single();
    if (r1.error) throw r1.error;
    book = r1.data;
    const r2 = await supabase.from('sections')
      .insert(secs.map((s, i) => ({ book_id: book.id, position: i + 1, title: s.title }))).select();
    if (r2.error) throw r2.error;
    const secId = Object.fromEntries(r2.data.map((s) => [s.position, s.id]));
    const rows = secs.flatMap((s, i) =>
      s.passages.map((t, j) => ({ book_id: book.id, section_id: secId[i + 1], position: j + 1, text: t })));
    for (let k = 0; k < rows.length; k += 500) {
      const r3 = await supabase.from('passages').insert(rows.slice(k, k + 500));
      if (r3.error) throw r3.error;
    }
    setTitle(''); setAuthor(''); setText(''); setRtl(false);
    loadBooks();
  } catch (err) {
    if (book) await supabase.from('books').delete().eq('id', book.id);
    setMsg(err.message);
  } finally { setBusy(false); }
}

  async function removeBook(b) {
  if (!confirm('Удалить книгу вместе с вашими заметками?')) return;
  if (b.pdf_path) await supabase.storage.from('pdfs').remove([b.pdf_path]);
  if (b.cover_path) await supabase.storage.from('covers').remove([b.cover_path]);
  await supabase.from('books').delete().eq('id', b.id);
  loadBooks();
}

    return (
    <main>
      <h1>Мои заметки к книгам</h1>

      {!session ? (
        <div className="stack">
          <p className="muted">Войдите, чтобы делать заметки. Ваши заметки видны только вам.</p>
          <input placeholder="Никнейм" value={nick} onChange={(e) => setNick(e.target.value)} autoComplete="username" />
          <input type="password" placeholder="Пароль" value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="row">
            <button onClick={() => auth('in')}>Войти</button>
            <button className="ghost" onClick={() => auth('up')}>Создать аккаунт</button>
          </div>
        </div>
      ) : (
        <div className="row">
          <span className="muted">{session.user.user_metadata?.nickname}</span>
          <button className="ghost" onClick={() => supabase.auth.signOut()}>Выйти</button>
        </div>
      )}
      {msg && <p className="err">{msg}</p>}

      {/* ---------- Закладки ---------- */}
      {session && notes.length > 0 && (() => {
  const bookById = Object.fromEntries(books.map((b) => [b.id, b]));
  const byGroup = {};
  for (const n of notes) {
    const b = bookById[n.book_id];
    if (!b) continue;
    const key = b.series || b.title.replace(/_/g, ' ');
    (byGroup[key] ||= []).push({ ...n, book: b });
  }
  return (
    <section className="bms">
      <h2>Мои заметки <span className="count">{notes.length}</span></h2>
      {Object.entries(byGroup).map(([name, list]) => (
        <details key={name}>
          <summary>{name} <span className="count">{list.length}</span></summary>
          {[...list]
            .sort((a, b) =>
              (a.book.part ?? 0) - (b.book.part ?? 0) || (a.page ?? 0) - (b.page ?? 0))
            .map((n) => (
              <div className="bm" key={n.id}>
                <Link href={`/pdf/${n.book.id}?page=${n.page || 1}`}>
                  <b>{n.title || (n.text || '').slice(0, 80) || 'Без названия'}</b>
                  <span className="muted">
                    {n.book.title.replace(/_/g, ' ')} · стр. {n.page}
                  </span>
                  {n.title && n.text && (
                    <span className="muted">«{n.text.slice(0, 100)}{n.text.length > 100 ? '…' : ''}»</span>
                  )}
                </Link>
              </div>
            ))}
        </details>
      ))}
    </section>
  );
})()}

      {/* ---------- Книги ---------- */}
      <h2>Книги <span className="count">{books.length}</span></h2>

      {books.length === 0 && (
        <div className="empty">
          <div className="empty-icon">📚</div>
          <p>Пока нет книг. Добавьте первую ниже.</p>
        </div>
      )}

      {books.length > 0 && (
        <input className="search" placeholder="Поиск по книгам…" value={q} onChange={(e) => setQ(e.target.value)} />
      )}

      {(() => {
        const s = q.trim().toLowerCase();
        const list = s
          ? books.filter((b) => [b.title, b.author, b.series].some((x) => (x || '').toLowerCase().includes(s)))
          : books;
        const groups = groupBooks(list);
        const openG = groups.find((g) => g.type === 'series' && g.name === openSeries);

        return (
          <>
            <div className="books">
              {groups.map((g) => {
                if (g.type === 'series') {
                  const first = g.parts[0];
                  return (
                    <article className={'card' + (openSeries === g.name ? ' open' : '')} key={'s-' + g.name}>
                      <button className="card-link as-btn" onClick={() => setOpenSeries(openSeries === g.name ? null : g.name)}>
                        <div className="cover" style={{ '--h': coverHue(g.name) }}>
                          {first.cover_path
                            ? <img src={coverUrl(first.cover_path)} alt="" loading="lazy" />
                            : <span className="cover-letter">{g.name.trim().charAt(0).toUpperCase()}</span>}
                          <span className="tag">{g.parts.length} ч.</span>
                        </div>
                        <div className="card-body">
                          <h3>{g.name} </h3>
                          <p>{first.author || 'Несколько частей'}</p>
                        </div>
                      </button>
                    </article>
                  );
                }
                const b = g.book;
                return (
                  <article className="card" key={b.id}>
                    <Link href={b.pdf_path ? `/pdf/${b.id}` : `/book/${b.id}`} className="card-link">
                      <div className="cover" style={{ '--h': coverHue(b.title) }}>
                        {b.cover_path
                          ? <img src={coverUrl(b.cover_path)} alt="" loading="lazy" />
                          : <span className="cover-letter">{b.title.trim().charAt(0).toUpperCase()}</span>}
                        <span className="tag">{b.pdf_path ? 'PDF' : 'Текст'}</span>
                        {b.owner_id && <span className="tag mine">Ваша</span>}
                      </div>
                      <div className="card-body">
                        <h3>{b.title.replace(/_/g, ' ')}</h3>
                        <p>{b.author || 'Автор не указан'}</p>
                      </div>
                    </Link>
                    {session && b.owner_id === session.user.id && (
                      <button className="del" title="Удалить" onClick={() => removeBook(b)}>×</button>
                    )}
                  </article>
                );
              })}
            </div>

            {openG && (
              <div className="parts">
                <div className="parts-head">
                  <h3>{openG.name}</h3>
                  <button className="ghost" onClick={() => setOpenSeries(null)}>Свернуть</button>
                </div>
                <div className="parts-list">
                  {openG.parts.map((p, i) => (
                    <Link key={p.id} className="part" href={p.pdf_path ? `/pdf/${p.id}` : `/book/${p.id}`}>
                      {p.title.replace(/_/g, ' \u00B7 ')}{p.author ? ` — ${p.author}\n` : ''}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </>
        );
      })()}

      {/* ---------- Добавление книги ---------- */}
      {session && (
        <form onSubmit={addBook} className="stack">
          <h2>Добавить книгу</h2>
          <p className="muted">
            Файл .txt, .pdf или вставленный текст. Строка «# Название» начинает новую главу, каждая
            следующая строка становится отдельным стихом или абзацем. Добавленную книгу видите только вы.
          </p>
          <input required placeholder="Название" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input placeholder="Автор (необязательно)" value={author} onChange={(e) => setAuthor(e.target.value)} />
          <label className="row">
            <input type="checkbox" style={{ width: 'auto' }} checked={rtl} onChange={(e) => setRtl(e.target.checked)} />
            Текст справа налево (арабский, иврит)
          </label>
          <input type="file" accept=".txt,.pdf,text/plain,application/pdf" onChange={onFile} />
          <textarea placeholder="…или вставьте текст сюда" value={text}
            onChange={(e) => { setText(e.target.value); setPdfFile(null); }} style={{ minHeight: 160 }} />
          <button disabled={busy || (!text && !pdfFile) || !title}>{busy ? 'Добавляю…' : 'Добавить книгу'}</button>
        </form>
      )}
      {info && <p className="muted">{info}</p>}
    </main>
  );
}
