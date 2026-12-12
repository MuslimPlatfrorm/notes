'use client';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../../lib/supabase';

const COLORS = ['#ffe14d', '#8de07a', '#ff9fcb', '#7cc6ff'];

function Page({ lib, pdf, n, width, ratio, marks }) {
  const wrap = useRef(), canvas = useRef(), text = useRef();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setShown(true), { rootMargin: '1000px' });
    io.observe(wrap.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!shown) return;
    let dead = false;
    let stop = () => {};
    (async () => {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: width / base.width });
      const dpr = window.devicePixelRatio || 1;
      const c = canvas.current;
      c.width = vp.width * dpr; c.height = vp.height * dpr;
      c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
      wrap.current.style.height = vp.height + 'px';
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0] }).promise;
      if (dead) return;
      const tc = await page.getTextContent();
      const t = text.current;
      t.innerHTML = '';
      t.style.setProperty('--scale-factor', vp.scale);
      await lib.renderTextLayer({ textContentSource: tc, container: t, viewport: vp }).promise;
      if (dead) return;
      const end = document.createElement('div');
      end.className = 'endOfContent';
      t.appendChild(end);
      t.onmousedown = () => t.classList.add('selecting');
      stop = () => t.classList.remove('selecting');
      document.addEventListener('mouseup', stop);
    })().catch(() => {});
    return () => { dead = true; document.removeEventListener('mouseup', stop); };
  }, [shown, width]);

  return (
    <div ref={wrap} className="pg" data-page={n} style={{ width, height: width * ratio }}>
      <canvas ref={canvas} />
      <div className="marks">
        {marks.flatMap((h) => h.rects.map((r, i) => (
          <div key={`${h.id}-${i}`} style={{
            position: 'absolute', left: r.x * 100 + '%', top: r.y * 100 + '%',
            width: r.w * 100 + '%', height: r.h * 100 + '%', background: h.color, mixBlendMode: 'multiply',
          }} />
        )))}
      </div>
      <div ref={text} className="textLayer" />
    </div>
  );
}

export default function PdfBook() {
  const { id } = useParams();
  const [book, setBook] = useState(null);
  const [lib, setLib] = useState(null);
  const [pdf, setPdf] = useState(null);
  const [ratio, setRatio] = useState(1.4);
  const [width, setWidth] = useState(0);
  const [marks, setMarks] = useState([]);
  const [notes, setNotes] = useState([]);
  const [cur, setCur] = useState(1);
  const [bar, setBar] = useState(null);
  const [tool, setTool] = useState(COLORS[0]);
  const [tab, setTab] = useState('page');
  const [q, setQ] = useState('');
  const [link, setLink] = useState(null);
  const [draft, setDraft] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [err, setErr] = useState('Загружаю…');
  const box = useRef();

  useEffect(() => {
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return setErr('Войдите на главной странице.');
        const b = await supabase.from('books').select('*').eq('id', id).single();
        if (b.error || !b.data.pdf_path) return setErr('Книга не найдена.');
        setBook(b.data);
        const [h, n] = await Promise.all([
          supabase.from('highlights').select('*').eq('book_id', id).order('created_at'),
          supabase.from('page_notes').select('*').eq('book_id', id).order('created_at'),
        ]);
        setMarks(h.data || []); setNotes(n.data || []);
        const file = await supabase.storage.from('pdfs').download(b.data.pdf_path);
        if (file.error) throw file.error;
        const pdfjs = await import('pdfjs-dist/build/pdf');
        pdfjs.GlobalWorkerOptions.workerSrc =
          'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const doc = await pdfjs.getDocument({ data: await file.data.arrayBuffer() }).promise;
        const v = (await doc.getPage(1)).getViewport({ scale: 1 });
        setRatio(v.height / v.width); setLib(pdfjs); setPdf(doc); setErr('');
      } catch (e) { setErr('Ошибка: ' + e.message); }
    })();
  }, [id]);

  useEffect(() => {
    const fit = () => setWidth(Math.min(900, (box.current?.clientWidth || 0) - 32));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [pdf]);

  function onScroll() {
    const mid = box.current.getBoundingClientRect().top + box.current.clientHeight / 3;
    for (const el of box.current.querySelectorAll('[data-page]')) {
      const r = el.getBoundingClientRect();
      if (r.top <= mid && r.bottom > mid) { setCur(+el.dataset.page); break; }
    }
  }

  function go(n) { box.current.querySelector(`[data-page="${n}"]`)?.scrollIntoView(); }

  function onUp() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return setBar(null);
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const el = (node.nodeType === 1 ? node : node.parentElement).closest('[data-page]');
    if (!el) return setBar(null);
    const b = el.getBoundingClientRect();
    const seen = new Set();
    const rects = [];
    for (const r of range.getClientRects()) {
      if (r.width < 2 || r.height < 2) continue;
      const q = { x: (r.left - b.left) / b.width, y: (r.top - b.top) / b.height, w: r.width / b.width, h: r.height / b.height };
      const key = [q.x, q.y, q.w, q.h].map((v) => Math.round(v * 1000)).join('-');
      if (!seen.has(key)) { seen.add(key); rects.push(q); }
    }
    if (!rects.length) return setBar(null);
    const rr = range.getBoundingClientRect();
    const b2 = { page: +el.dataset.page, rects, text: sel.toString().trim().slice(0, 500), x: rr.left + rr.width / 2, y: rr.top };
    if (tool) addMark(tool, false, b2); else setBar(b2);
  }

  async function addMark(color, withNote, b = bar) {
    window.getSelection().removeAllRanges();
    setBar(null);
    const { data, error } = await supabase.from('highlights')
      .insert({ book_id: Number(id), page: b.page, rects: b.rects, text: b.text, color }).select().single();
    if (error) return alert(error.message);
    setMarks((m) => [...m, data]);
    if (withNote) { setCur(b.page); setLink(data.id); }
  }

  async function delMark(mid) {
    await supabase.from('highlights').delete().eq('id', mid);
    setMarks(marks.filter((h) => h.id !== mid));
    setNotes(notes.filter((n) => n.highlight_id !== mid));
    if (link === mid) setLink(null);
  }

  async function saveTitle(hid, value) {
    const t = value.trim() || null;
    if (t === (marks.find((h) => h.id === hid)?.title || null)) return;
    const { error } = await supabase.from('highlights').update({ title: t }).eq('id', hid);
    if (error) return alert(error.message);
    setMarks(marks.map((h) => (h.id === hid ? { ...h, title: t } : h)));
  }

  async function saveNote() {
    if (!draft.trim() && !noteTitle.trim()) return;
    const hl = marks.find((h) => h.id === link);
    const { data, error } = await supabase.from('page_notes')
      .insert({ book_id: Number(id), page: hl ? hl.page : cur, highlight_id: link, title: noteTitle.trim() || null, body: draft.trim() })
      .select().single();
    if (error) return alert(error.message);
    setNotes([...notes, data]); setDraft(''); setNoteTitle(''); setLink(null);
  }

  async function delNote(nid) {
    await supabase.from('page_notes').delete().eq('id', nid);
    setNotes(notes.filter((n) => n.id !== nid));
  }

  const pageMarks = marks.filter((h) => h.page === cur);
  const pageNotes = notes.filter((n) => n.page === cur);
  const quote = (hid) => marks.find((h) => h.id === hid)?.text;
  const items = [
    ...notes.map((n) => ({
      key: 'n' + n.id, page: n.page, quote: n.highlight_id ? quote(n.highlight_id) : '', body: n.body, title: n.title || marks.find((h) => h.id === n.highlight_id)?.title,
      color: marks.find((h) => h.id === n.highlight_id)?.color,
    })),
    ...marks.filter((h) => !notes.some((n) => n.highlight_id === h.id))
      .map((h) => ({ key: 'h' + h.id, page: h.page, quote: h.text, title: h.title, body: '', color: h.color })),
  ]
    .filter((i) => !q || `${i.title || ''} ${i.body} ${i.quote}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.page - b.page);

  return (
    <div className="viewer">
      <div className="reader" ref={box} onScroll={onScroll} onMouseUp={onUp} onTouchEnd={() => setTimeout(onUp, 300)}>
        {pdf && width > 0 && Array.from({ length: pdf.numPages }, (_, i) => i + 1).map((n) => (
          <Page key={n} lib={lib} pdf={pdf} n={n} width={width} ratio={ratio} marks={marks.filter((h) => h.page === n)} />
        ))}
      </div>

      <aside className="side">
        <Link href="/">← К списку</Link>
        <h2>{book?.title}</h2>
        {err && <p className={err.startsWith('Загр') ? 'muted' : 'err'}>{err}</p>}
        <div className="row">
          <span>Маркер</span>
          {COLORS.map((c) => (
            <button key={c} className="sw" aria-pressed={tool === c} aria-label="Выбрать маркер"
              style={{ background: c, outline: tool === c ? '3px solid var(--accent)' : 'none', outlineOffset: 2 }}
              onClick={() => setTool(tool === c ? null : c)} />
          ))}
          <button className="ghost" onClick={() => setTool(null)}>выкл</button>
        </div>
        {pdf && (
          <div className="row">
            <span>Страница</span>
            <input type="number" min="1" max={pdf.numPages} value={cur} onChange={(e) => go(+e.target.value)} style={{ width: 80 }} />
            <span className="muted">из {pdf.numPages}</span>
          </div>
        )}

        <div className="row">
          <button className={tab === 'page' ? '' : 'ghost'} onClick={() => setTab('page')}>Эта страница</button>
          <button className={tab === 'all' ? '' : 'ghost'} onClick={() => setTab('all')}>Всё в книге</button>
        </div>

        {tab === 'all' && (
          <div>
            <input placeholder="Поиск по заметкам" value={q} onChange={(e) => setQ(e.target.value)} />
            {items.length === 0 && <p className="muted">{q ? 'Ничего не найдено.' : 'Пока нет заметок и выделений.'}</p>}
            {items.map((i) => (
              <button key={i.key} className="item" onClick={() => go(i.page)}>
                <span className="muted">Стр. {i.page}</span>
                {i.quote && <span className="q" style={{ borderLeft: `4px solid ${i.color}` }}>{i.quote}</span>}
                {i.title && <span><strong>{i.title}</strong></span>}
                {i.body && <span>{i.body}</span>}
              </button>
            ))}
          </div>
        )}

        {tab === 'page' && (<>
        <h2>Выделения на странице</h2>
        {pageMarks.length === 0 && <p className="muted">Выберите маркер и проведите мышью по тексту.</p>}
        {pageMarks.map((h) => (
          <div key={h.id} className="mark">
            <div className="row">
              <span className="sw" style={{ background: h.color, flex: 'none' }} />
              <input defaultValue={h.title || ''} placeholder="Заголовок выделения" maxLength={120}
                onBlur={(e) => saveTitle(h.id, e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
              <button className="ghost" onClick={() => setLink(h.id)}>заметка</button>
              <button className="ghost" onClick={() => delMark(h.id)} aria-label="Удалить выделение">✕</button>
            </div>
            <p className="muted">{h.text}</p>
          </div>
        ))}

        <h2>Заметки к странице {cur}</h2>
        {pageNotes.map((n) => (
          <div className="note" key={n.id}>
            <button className="ghost" onClick={() => delNote(n.id)} aria-label="Удалить заметку">✕</button>
            {n.title && <strong>{n.title}{'\n'}</strong>}
            {n.highlight_id && <em>«{quote(n.highlight_id)}»{'\n'}</em>}
            {n.body}
          </div>
        ))}
        {link && (
          <p className="muted">К выделению: «{quote(link)}»{' '}
            <button className="ghost" onClick={() => setLink(null)}>отмена</button></p>
        )}
        <div className="stack">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`Заметка к странице ${cur}`} />
          <button onClick={saveNote}>Сохранить заметку</button>
        </div>
        </>)}
      </aside>

      {bar && (
        <div className="bar" style={{ left: bar.x, top: bar.y - 8 }} onMouseDown={(e) => e.preventDefault()}>
          {COLORS.map((c) => (
            <button key={c} className="sw" style={{ background: c }} onClick={() => addMark(c, false)} aria-label="Выделить маркером" />
          ))}
          <button onClick={() => addMark(COLORS[0], true)}>Заметка</button>
        </div>
      )}
    </div>
  );
}
