import {cleanQuote,lineRects} from './selection.mjs';

const phrase=m=>cleanQuote(m.text||'').replace(/\s+/gu,'');
function sameLines(a,b,sameText){
  if(!a.length||a.length!==b.length)return false;
  return a.every((r,i)=>{
    const t=b[i];
    const x=Math.min(r.x+r.w,t.x+t.w)-Math.max(r.x,t.x);
    const y=Math.min(r.y+r.h,t.y+t.h)-Math.max(r.y,t.y);
    // Compare each line in both directions. A subphrase, the same words
    // elsewhere, or two columns must not erase one another.
    return x>=Math.max(r.w,t.w)*(sameText ? .85:.992)&&
      y>=Math.max(r.h,t.h)*(sameText ? .62:.94);
  });
}
export function matchingMark(marks,draft,ratio){
  if(!draft)return;
  const lines=lineRects(draft.rects,ratio),key=phrase(draft);
  return marks.find(m=>m.page===draft.page&&sameLines(lineRects(m.rects,ratio),lines,!!key&&phrase(m)===key));
}
// Inputs are newest-first. Keep one visible colour and all ids for one-click
// removal, without modifying database rows just because a page was viewed.
export function collapseMarks(marks,ratio){
  const pages=new Map(),out=[];
  for(const m of marks){
    const key=(m.book_id??'')+':'+m.page;
    let group=pages.get(key);
    if(!group)pages.set(key,group=[]);
    const lines=lineRects(m.rects,ratio),text=phrase(m);
    const prior=group.find(p=>sameLines(p.lines,lines,!!text&&p.text===text));
    if(prior){
      prior.mark.layerIds.push(m.id);
      if(!prior.mark.title&&m.title)prior.mark.title=m.title;
    }else{
      const mark={...m,layerIds:[m.id]};
      group.push({lines,text,mark});
      out.push(mark);
    }
  }
  return out;
}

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
export async function eraseQuote(db,uid,bookId,highlightId,layerIds=[highlightId]){
  const own=query=>query.eq('user_id',uid).eq('book_id',bookId);
  const links=await result(own(db.from('page_notes').update({highlight_id:null}))
    .in('highlight_id',layerIds).select('id'));
  async function reconnect(id){
    if(links.length)await result(own(db.from('page_notes').update({highlight_id:id}))
      .in('id',links.map(n=>n.id)).is('highlight_id',null));
  }
  let original;
  try{
    const removed=await result(own(db.from('highlights').delete()).in('id',layerIds).select());
    original=removed.find(r=>r.id===highlightId)||removed[0];
    if(!original)throw Error('Missing highlight');
    if(!original.title)original.title=removed.find(r=>r.title)?.title;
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
