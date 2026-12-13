// Only fields that may be included in the public HTML. Never serialize a storage path to a PDF.
export function publicShelf(rows) {
  if(!Array.isArray(rows))return [];
  return rows.filter(b=>b?.owner_id===null && b.id && typeof b.title==='string')
    .map(({id,title,author,part,series,pdf_path,cover_path})=>({
      id,title,author:author??null,part:part??null,series:series??null,
      owner_id:null,pdf_path:Boolean(pdf_path),cover_path:cover_path??null
    }));
}

// The reader still requests a fresh signed URL under the current user's storage policies.
let recent;
export function cacheBooks(uid,books) {
  recent=uid && uid!=='guest' && books ? {uid,expires:Date.now()+60000,books:new Map(books.map(b=>[String(b.id),b]))} : null;
}
export function lookupBook(uid,id) {
  if(!recent || uid!==recent.uid || Date.now()>recent.expires)return null;
  return recent.books.get(String(id)) || null;
}
