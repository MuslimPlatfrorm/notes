// UI-only state (touch grips, selection orientation, etc.) is never a database column.
export function highlightRow(bookId,{page,rects,text},color) {
  return {book_id:Number(bookId),page,rects,text,color};
}
export function missingTitle(err){
  return ['PGRST204','42703'].includes(err?.code)&&/\btitle\b/i.test(err.message||'');
}
// Older installations of supabase/pdf.sql have only "body". Retry only if
// PostgREST rejected the column before the write, never on a network timeout.
export async function writePageNote(write,{title='',body=''}){
  try{return await result(write({title,body}))}
  catch(error){
    if(!missingTitle(error))throw error;
    return result(write({body:[title,body].filter(Boolean).join('\n\n')}));
  }
}

export const clean = s => (s || '').replace(/_/g, ' ').trim();
export const normalize = s => clean(s).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g,' ');
export const matches = (q, ...fields) => normalize(q).split(' ').every(w => normalize(fields.join(' ')).includes(w));
export const href = (book, item = {}) => book.pdf_path
  ? '/pdf/' + book.id + (item.page ? '?page=' + Number(item.page) : '')
  : '/book/' + book.id + (item.passage_id ? '#p-' + Number(item.passage_id) : item.section ? '?section=' + Number(item.section) : '');

// Preserve the series key for favorites while correcting the display credit.
export function seriesTitle(book) {
  if(book.owner_id===null && [1,2].includes(Number(book.id)) &&
     normalize(book.series)==='коран (перевод э. кулиева)' &&
     normalize(book.author)==='абу адель') return 'Коран · перевод и краткое толкование';
  return clean(book.series);
}

export function groupBooks(books) {
  const groups = new Map();
  for (const book of books) {
    const key = book.series ? JSON.stringify([book.owner_id,book.series]) : String(book.id);
    if (!groups.has(key)) groups.set(key, {key, name:seriesTitle(book) || clean(book.title), parts:[]});
    groups.get(key).parts.push(book);
  }
  return [...groups.values()].map(g => {
    g.parts.sort((a,b) => (a.part || 0)-(b.part || 0) || a.id-b.id);
    return {...g, first:g.parts[0]};
  });
}

export function parse(text) {
  const sections = [];
  let cur;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('# ')) {
      cur = { title:line.slice(2).trim(), passages:[] };
      sections.push(cur);
    } else {
      if (!cur) { cur = { title:'Текст', passages:[] }; sections.push(cur); }
      cur.passages.push(line);
    }
  }
  return sections.filter(s => s.passages.length);
}

export async function result(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

// Keep filters and ordering identical between pages. Also handles a server cap below 500.
export async function rows(factory, signal) {
  const all = [];
  for (;;) {
    let query = factory().range(all.length, all.length + 499);
    if (signal) query = query.abortSignal(signal);
    const { data, error, count } = await query;
    if (error) throw error;
    all.push(...data);
    if (!data.length || (count != null ? all.length >= count : data.length < 500)) return all;
  }
}
export function read(key, fallback = null) {
  try { return JSON.parse(localStorage.getItem('reader.' + key)) ?? fallback; } catch { return fallback; }
}
export function write(key, value) {
  try { localStorage.setItem('reader.' + key, JSON.stringify(value)); return true; } catch { return false; }
}
export function remember(uid, book, position) {
  const key = 'progress.' + uid;
  const list = read(key, []).filter(r => r.id !== book.id);
  write(key, [{id:book.id, page:position.page, section:position.section}, ...list].slice(0,80));
}
export function pageNumber(value, total) {
  return Math.min(total, Math.max(1, Math.trunc(Number(value)) || 1));
}
export function indexBy(items, field) {
  const m = new Map();
  for (const i of items) {
    if (!m.has(i[field])) m.set(i[field], []);
    m.get(i[field]).push(i);
  }
  return m;
}
