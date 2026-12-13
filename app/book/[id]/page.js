'use client';
import { useState,useEffect,useMemo } from 'react';
import { useParams } from 'next/navigation';
import { supabase as db } from '../../../lib/supabase';
import { useUser,Auth,ReaderHeader,Bookmark,Editor,ConfirmAction,Icon,Failure,fetchRows } from '../../ui';
import { indexBy,rows,result,remember,read,write,matches } from '../../data.mjs';

export default function Book() {
  const {id}=useParams(), user=useUser();
  return user===undefined?<ReaderHeader/>:<TextReader key={id+(user?.id||'guest')} id={id} user={user}/>;
}
function TextReader({id,user}) {
  const [book,setBook]=useState(null), [sections,setSections]=useState([]), [sec,setSec]=useState(null);
  const [passages,setPassages]=useState(null), [notes,setNotes]=useState([]), [modal,open]=useState(null);
  const [error,fail]=useState(''), [query,search]=useState(''), [size,zoom]=useState(21);
  const [target,focus]=useState(null), [attempt,retry]=useState(0);
  const uid=user?.id||'guest';
  useEffect(()=>{
    const c=new AbortController(), signal=c.signal;
    fail('');zoom(read('size',21));
    const pid=Number(location.hash.match(/^#p-(\d+)$/)?.[1]);
    const sid=Number(new URLSearchParams(location.search).get('section'));
    const last=read('progress.'+uid,[]).find(b=>String(b.id)===id);
    Promise.all([
      result(db.from('books').select('*').eq('id',id).abortSignal(signal).single()),
      rows(()=>db.from('sections').select('id,title,position',{count:'exact'}).eq('book_id',id).order('position').order('id'),signal),
      pid?result(db.from('passages').select('section_id').eq('book_id',id).eq('id',pid).abortSignal(signal).maybeSingle()):null
    ]).then(([b,list,p])=>{
      if(signal.aborted)return;
      if(!list.length)return fail('У книги пока нет глав.');
      setBook(b);setSections(list);focus(p?pid:null);
      setSec(list.find(s=>s.id===(p?.section_id||sid||last?.section))||list[0]);
    }).catch(()=>{if(!signal.aborted)fail('Не удалось открыть книгу или оглавление.')});
    if(uid!=='guest')fetchRows('notes',id,signal,uid).then(n=>{if(!signal.aborted)setNotes(n.reverse())}).catch(()=>{if(!signal.aborted)fail('Не удалось получить заметки.')});
    return ()=>c.abort();
  },[id,uid,attempt]);
  useEffect(()=>{
    if(!sec)return;
    const c=new AbortController();
    setPassages(null);search('');
    rows(()=>db.from('passages').select('id,position,text',{count:'exact'}).eq('section_id',sec.id).order('position').order('id'),c.signal)
      .then(data=>{
        if(c.signal.aborted)return;
        setPassages(data);remember(uid,book,{section:sec.id,label:sec.title});
      }).catch(()=>{if(!c.signal.aborted)fail('Не удалось загрузить главу.')});
    return ()=>c.abort();
  },[sec]);
  useEffect(()=>{
    if(passages&&target) document.getElementById('p-'+target)?.scrollIntoView({block:'center'});
  },[passages,target]);
  const byPassage=useMemo(()=>indexBy(notes,'passage_id'),[notes]);
  const index=sections.indexOf(sec);
  function go(i){
    const s=sections[i]; if(!s)return;
    history.replaceState(history.state,'','?section='+s.id);
    focus(null);fail('');setSec(s);window.scrollTo(0,0);
  }
  function resize(delta){const next=Math.max(16,Math.min(34,size+delta));zoom(next);write('size',next)}
  async function remove(n){
    try{await result(db.from('notes').delete().eq('id',n.id).select('id').single());setNotes(old=>old.filter(x=>x.id!==n.id))}
    catch{fail('Не удалось удалить заметку.')}
  }
  const visible=passages?.filter(p=>!query||matches(query,p.text,...(byPassage.get(p.id)||[]).map(n=>n.body)));
  const close=()=>open(null);
  return <>
    <ReaderHeader book={book}><button className="icon" title="Уменьшить шрифт" onClick={()=>resize(-2)}>А−</button><button className="icon" title="Увеличить шрифт" onClick={()=>resize(2)}>А+</button></ReaderHeader>
    <main className="reading">
      {error&&<Failure message={error} retry={()=>retry(x=>x+1)}/>}
      {sec&&<><div className="row">
        <button className="icon" title="Предыдущая глава" disabled={!index} onClick={()=>go(index-1)}><Icon name="left"/></button>
        <select value={sec.id} aria-label="Глава" onChange={e=>go(e.target.selectedIndex)}>{sections.map(s=><option value={s.id} key={s.id}>{s.title}</option>)}</select>
        <button className="icon" title="Следующая глава" disabled={index===sections.length-1} onClick={()=>go(index+1)}><Icon name="right"/></button>
      </div>
      <input type="search" value={query} onChange={e=>search(e.target.value)} aria-label="Поиск по главе" placeholder="Поиск по главе и заметкам"/>
      <h1 dir="auto">{sec.title}</h1></>}
      {!passages&&!error&&<p role="status">Открываем книгу…</p>}
      {visible?.length===0&&<p>Ничего не найдено.</p>}
      {visible?.map(p=><article key={p.id} id={'p-'+p.id} className={'passage '+(target===p.id?'target':'')}>
        <div className="row spread"><small>§ {p.position}</small><div className="row">
          <button className="icon" title="Добавить закладку" onClick={()=>open(user?{bm:p}:'auth')}><Icon name="bookmark"/></button>
          <button className="icon" title="Добавить заметку" onClick={()=>open(user?{pid:p.id}:'auth')}><Icon name="note"/></button>
        </div></div>
        <div className="para" dir={book.rtl?'rtl':'auto'} style={{fontSize:size}}>{p.text}</div>
        {byPassage.get(p.id)?.map(n=><div key={n.id} className="record"><span dir="auto">{n.body}</span>
          <button className="icon" title="Редактировать" onClick={()=>open({pid:p.id,n})}><Icon name="note"/></button>
          <button className="icon" title="Удалить заметку" onClick={()=>open({deleting:n})}><Icon name="trash"/></button></div>)}
      </article>)}
      {sec&&<div className="row spread"><button className="outline" disabled={!index} onClick={()=>go(index-1)}>Назад</button><small>{index+1} / {sections.length}</small><button disabled={index===sections.length-1} onClick={()=>go(index+1)}>Далее</button></div>}
    </main>
    {modal?.deleting&&<ConfirmAction title="Удалить заметку?" close={close} accept={()=>remove(modal.deleting)}>Восстановить текст заметки после удаления не получится.</ConfirmAction>}
    {modal==='auth'&&<Auth close={close}/>}
    {modal?.bm&&<Bookmark close={close} book={book} passage={modal.bm}/>}
    {modal?.pid&&<Editor title={'Заметка · '+sec.title} fields={[[ 'body','Ваш текст',modal.n?.body]]} close={close} save={async v=>{
      const n=modal.n;
      const data=await result((n?db.from('notes').update(v).eq('id',n.id):db.from('notes').insert({...v,book_id:book.id,passage_id:modal.pid})).select().single());
      setNotes(old=>n?old.map(x=>x.id===n.id?data:x):[...old,data]);
    }}/>}
  </>;
}
