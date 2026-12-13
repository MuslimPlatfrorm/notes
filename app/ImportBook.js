'use client';
import { useState } from 'react';
import { supabase as db } from '../lib/supabase';
import { Modal, Icon } from './ui';
import { parse, result } from './data.mjs';

async function pdfBook(uid,file,meta) {
  const magic=await file.slice(0,1024).text();
  if(!magic.includes('%PDF-'))throw Error('Файл не похож на PDF.');
  const bucket=db.storage.from('pdfs');
  const path=uid+'/'+crypto.randomUUID()+'.pdf';
  await result(bucket.upload(path,file,{contentType:'application/pdf'}));
  // Personal documents must never be copied into the public covers bucket.
  try {
    return await result(db.from('books').insert({...meta,pdf_path:path}).select().single());
  } catch(e) {
    if(e.code)await bucket.remove([path]);
    throw e;
  }
}
async function textBook(text,meta,status) {
  const sections=parse(text);
  if(!sections.length) throw Error('Нет текста для чтения.');
  const book=await result(db.from('books').insert(meta).select().single());
  try {
    for(let i=0;i<sections.length;i+=200){
      const chunk=sections.slice(i,i+200);
      const inserted=await result(db.from('sections').insert(chunk.map((s,k)=>({book_id:book.id,position:i+k+1,title:s.title}))).select('id,position'));
      if(inserted.length!==chunk.length)throw Error('Не получены все главы.');
      const ids=new Map(inserted.map(s=>[s.position,s.id]));
      const parts=chunk.flatMap((s,k)=>s.passages.map((t,j)=>({book_id:book.id,section_id:ids.get(i+k+1),position:j+1,text:t})));
      for(let j=0;j<parts.length;j+=500){
        status('Загрузка · '+Math.round(100*(i+chunk.length*j/parts.length)/sections.length)+'%');
        await result(db.from('passages').insert(parts.slice(j,j+500)));
      }
    }
    return book;
  }catch(e){await db.from('books').delete().eq('id',book.id);throw e}
}

export default function ImportBook({uid,added,close}) {
  const [title,name]=useState(''), [pdf,setPdf]=useState(null), [text,setText]=useState('');
  const [status,busy]=useState(''), [error,fail]=useState('');
  async function choose(e) {
    const f=e.target.files[0]; if(!f)return;
    const isPdf=/\.pdf$/i.test(f.name);
    e.target.value='';fail('');
    if(!/\.(pdf|txt)$/i.test(f.name)||f.size>(isPdf?50:5)*1024*1024)return fail('Выберите PDF до 50 МБ или TXT до 5 МБ.');
    busy('Чтение файла…');
    try{
      const data=isPdf?'':await f.text();
      setPdf(isPdf?f:null);setText(data);name(title||f.name.replace(/\.(txt|pdf)$/i,''));
    }catch{fail('Не удалось прочитать файл.')}finally{busy('')}
  }
  async function submit(e) {
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const meta={title:title.trim(),author:f.get('author').trim()||null,rtl:f.has('rtl')};
    busy('Добавление…');fail('');
    try{added(await (pdf?pdfBook(uid,pdf,meta):textBook(text,meta,busy)))}
    catch(err){fail('Не удалось добавить книгу. Проверьте файл и подключение.')}finally{busy('')}
  }
  return <Modal title="Добавить книгу" close={close} busy={!!status}>
    <form className="stack" onSubmit={submit}>
      <label className="upload"><Icon name="plus" size={21}/><span>Выбрать файл<small>PDF до 50 МБ или TXT до 5 МБ</small></span><input aria-label="Выбрать файл"  type="file" accept=".txt,.pdf" disabled={!!status} onChange={choose}/></label>
      {pdf&&<button type="button" className="outline selectedFile" onClick={()=>setPdf(null)} disabled={!!status}>{pdf.name} ×</button>}
      <label>Название<input required value={title} onChange={e=>name(e.target.value)}/></label>
      <label>Автор (необязательно)<input name="author"/></label>
      {!pdf&&<><label>Или вставьте текст<textarea dir="auto" placeholder={'# Название главы\nКаждый абзац с новой строки'} value={text} onChange={e=>setText(e.target.value)} rows="5"/></label>
      <label className="row"><input type="checkbox" name="rtl"/>Читать справа налево</label></>}
      {pdf&&<small>Для личных PDF используется нейтральная обложка. Сам PDF загружается в закрытое хранилище.</small>}
      {error&&<p role="alert">{error}</p>}
      <button disabled={!!status||!title.trim()||(!pdf&&!text.trim())}>{status||'Добавить на полку'}</button>
    </form>
  </Modal>;
}
