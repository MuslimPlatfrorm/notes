// The PDF is shared. Book ids are user-specific so that positions and
// annotations never collide with any of the six scanned volumes.
export const editionPath='editions/rst-dc-verses-notes-a5.pdf';
export async function openEdition(db,uid) {
  const find=async()=>result(db.from('books').select('*').eq('owner_id',uid)
    .eq('pdf_path',editionPath).order('id').range(0,0));
  const [book]=await find();
  if(book)return book;
  try{
    return await result(db.from('books').insert({
      title:'Библия · электронная версия',author:'Синодальный перевод · Only Bible',
      pdf_path:editionPath,rtl:false
    }).select().single());
  }catch(error){
    const [existing]=await find();
    if(existing)return existing;
    throw error;
  }
}

// UI-only state (touch grips, selection orientation, etc.) is never a database column.
export function highlightRow(bookId,{page,rects,text},color) {
  return {book_id:Number(bookId),page,rects,text,color};
}

// Preserve notes on older schemas where deleting a highlight cascades.
// Only reconnect the notes detached by this action. Never claim other notes.
export async function eraseQuote(db,uid,bookId,highlightId){
  const own=query=>query.eq('user_id',uid).eq('book_id',bookId);
  const links=await result(own(db.from('page_notes').update({highlight_id:null}))
    .eq('highlight_id',highlightId).select('id'));
  async function reconnect(id){
    if(links.length)await result(own(db.from('page_notes').update({highlight_id:id}))
      .in('id',links.map(n=>n.id)).is('highlight_id',null));
  }
  let original;
  try{
    original=await result(own(db.from('highlights').delete()).eq('id',highlightId).select().single());
  }catch(error){
    await reconnect(highlightId).catch(()=>{});
    throw error;
  }
  // The full row comes from DELETE, even when the sidebar only loaded the index.
  let restored;
  return async()=>{
    if(!restored){
      const row=highlightRow(bookId,original,original.color);
      row.user_id=uid;
      if(original.title!=null)row.title=original.title;
      if(original.created_at)row.created_at=original.created_at;
      restored=await result(db.from('highlights').insert(row).select().single());
    }
    await reconnect(restored.id);
    return restored;
  };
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
