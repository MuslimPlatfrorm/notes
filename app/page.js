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

      <h2>Книги <span className="count">{books.length}</span></h2>

    {books.length === 0 && (
      <div className="empty">
    <div className="empty-icon">📚</div>
    <p>Пока нет книг. Добавьте первую ниже.</p>
  </div>
)}

<div className="books">
  {books.map((b) => (
    <article className="card" key={b.id}>
      <Link href={b.pdf_path ? `/pdf/${b.id}` : `/book/${b.id}`} className="card-link">
        <div className="cover" style={{ '--h': coverHue(b.title) }}>
          <span className="cover-letter">{b.title.trim().charAt(0).toUpperCase()}</span>
          <span className="tag">{b.pdf_path ? 'PDF' : 'Текст'}</span>
          {b.owner_id && <span className="tag mine">Ваша</span>}
        </div>
        <div className="card-body">
          <h3>{b.title}</h3>
          <p>{b.author || 'Автор не указан'}</p>
        </div>
      </Link>
      {session && b.owner_id === session.user.id && (
        <button className="del" title="Удалить" onClick={() => removeBook(b)}>×</button>
      )}
    </article>
  ))}
</div>
      {session && (
        <form onSubmit={addBook} className="stack">
          <h2>Добавить книгу</h2>
          <p className="muted">
            Файл .txt, .pdf или вставленный текст. Строка «# Название» начинает новую главу, каждая
            следующая строка становится отдельным стихом или абзацем. Добавленную книгу видите только вы.
          </p>
          <input required placeholder="Название" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input placeholder="Автор (необязательно)" value={author} onChange={(e) => setAuthor(e.target.value)} />
          <label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={rtl} onChange={(e) => setRtl(e.target.checked)} />
            Текст справа налево (арабский, иврит)</label>
          <input type="file" accept=".txt,.pdf,text/plain,application/pdf" onChange={onFile} />
          <textarea placeholder="…или вставьте текст сюда" value={text} onChange={(e) => { setText(e.target.value); setPdfFile(null); }} style={{ minHeight: 160 }} />
          <button disabled={busy || (!text && !pdfFile) || !title}>{busy ? 'Добавляю…' : 'Добавить книгу'}</button>
        </form>
      )}
      {info && <p className="muted">{info}</p>}
    </main>
  );
}
