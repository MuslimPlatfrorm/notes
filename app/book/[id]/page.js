'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../../lib/supabase';

export default function Book() {
  const { id } = useParams();
  const [session, setSession] = useState(null);
  const [book, setBook] = useState(null);
  const [sections, setSections] = useState([]);
  const [sec, setSec] = useState(null);
  const [passages, setPassages] = useState([]);
  const [notes, setNotes] = useState([]);
  const [open, setOpen] = useState(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    (async () => {
      const b = await supabase.from('books').select('*').eq('id', id).single();
      setBook(b.data);
      const s = await supabase.from('sections').select('*').eq('book_id', id).order('position');
      setSections(s.data || []);
      if (s.data?.length) setSec(s.data[0].id);
    })();
  }, [id]);

  useEffect(() => {
    if (!sec) return;
    (async () => {
      const p = await supabase.from('passages').select('*').eq('section_id', sec).order('position');
      setPassages(p.data || []);
      setOpen(null);
      if (p.data?.length) {
        const n = await supabase.from('notes').select('*')
          .in('passage_id', p.data.map((x) => x.id)).order('created_at');
        setNotes(n.data || []);
      } else setNotes([]);
    })();
  }, [sec]);

  async function save(pid) {
    if (!draft.trim()) return;
    const { data, error } = await supabase.from('notes')
      .insert({ book_id: Number(id), passage_id: pid, body: draft.trim() }).select().single();
    if (error) return alert(error.message);
    setNotes([...notes, data]); setDraft(''); setOpen(null);
  }

  async function remove(nid) {
    await supabase.from('notes').delete().eq('id', nid);
    setNotes(notes.filter((n) => n.id !== nid));
  }

  if (!book) return <main><Link href="/">← К списку</Link><p className="muted">Книга не найдена или недоступна.</p></main>;

  return (
    <main>
      <Link href="/">← К списку</Link>
      <h1>{book.title}</h1>
      <select value={sec || ''} onChange={(e) => setSec(Number(e.target.value))} aria-label="Глава">
        {sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
      </select>
      {!session && <p className="muted">Войдите на главной странице, чтобы делать заметки.</p>}

      {passages.map((p) => (
        <div key={p.id} className={`passage ${book.rtl ? 'rtl' : ''}`}>
          <span className="num">{p.position}</span>{p.text}
          {session && <button className="ghost" onClick={() => { setOpen(open === p.id ? null : p.id); setDraft(''); }}>заметка</button>}
          {notes.filter((n) => n.passage_id === p.id).map((n) => (
            <div className="note" key={n.id}>
              <button className="ghost" onClick={() => remove(n.id)} aria-label="Удалить заметку">✕</button>
              {n.body}
            </div>
          ))}
          {open === p.id && (
            <div className="stack" style={{ direction: 'ltr', fontFamily: 'system-ui' }}>
              <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ваша заметка" />
              <button onClick={() => save(p.id)}>Сохранить заметку</button>
            </div>
          )}
        </div>
      ))}
    </main>
  );
}
