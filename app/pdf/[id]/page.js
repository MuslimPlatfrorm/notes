'use client';
import { useState,useRef,useEffect,useLayoutEffect,useMemo } from 'react';
import { useParams } from 'next/navigation';
import { supabase as db } from '../../../lib/supabase';
import { useUser,Auth,ReaderHeader,Bookmark,Editor,Icon,Failure,fetchRows } from '../../ui';
import { indexBy,matches,result,remember,read,pageNumber } from '../../data.mjs';

const colors=['#ffe14d','#8de07a','#ff9fcb','#7cc6ff'];
import {lookupBook} from '../../catalog.mjs';
import {selectionRects} from '../../selection.mjs';
const safeColor=c=>/^#[\da-f]{6}$/i.test(c)?c:colors[0];

function Page({lib,pdf,n,width,height,marks,onPaint}) {
  const box=useRef(), [error,fail]=useState(false),[attempt,retry]=useState(0);
  useEffect(()=>{
    // Each render owns its DOM nodes, including when a resize cancels an older task.
    let dead=false,render,textTask;
    const host=box.current;
    const canvas=document.createElement('canvas'),layer=document.createElement('div');
    layer.className='textLayer';
    host.replaceChildren(canvas,layer);fail(false);
    (async()=>{
      const page=await pdf.getPage(n);
      if(dead)return;
      const base=page.getViewport({scale:1});
      const vp=page.getViewport({scale:Math.min(width/base.width,height/base.height)});
      const dpr=Math.min(devicePixelRatio||1,2,Math.sqrt(3500000/(vp.width*vp.height)));
      host.parentElement.style.width=vp.width+'px';host.parentElement.style.height=vp.height+'px';
      canvas.width=Math.ceil(vp.width*dpr);canvas.height=Math.ceil(vp.height*dpr);
      render=page.render({canvasContext:canvas.getContext('2d'),viewport:vp,transform:[dpr,0,0,dpr,0,0]});
      await render.promise;
      if(dead)return;
      onPaint(true);
      layer.style.setProperty('--total-scale-factor',vp.scale);
      layer.style.setProperty('--scale-factor',vp.scale);
      const content=await page.getTextContent();
      if(dead)return;
      textTask=lib.renderTextLayer({textContentSource:content,container:layer,viewport:vp});
      await textTask.promise;
      page.cleanup();
    })().catch(()=>{if(!dead)fail(true)});
    return ()=>{dead=true;render?.cancel();textTask?.cancel();canvas.width=0;host.replaceChildren()};
  },[pdf,n,width,height,attempt,lib]);
  return <div className="slot" style={{width,height:height+16}}>
    <div className="page" data-page={n} style={{width,height}}>
      <div ref={box}/>
      {error&&<button className="renderRetry" onClick={()=>retry(x=>x+1)}>Загрузить страницу {n} ещё раз</button>}
      {marks?.map(m=>Array.isArray(m.rects)&&m.rects.map((r,i)=><div className="highlight" key={m.id+'-'+i} style={{left:r.x*100+'%',top:r.y*100+'%',width:r.w*100+'%',height:r.h*100+'%',backgroundColor:safeColor(m.color)}}/>))}
    </div>
  </div>;
}

export default function PdfBook(){
  const {id}=useParams(),user=useUser();
  const [attempt,retry]=useState(0), [login,setLogin]=useState(false);
  if(!user)return <><ReaderHeader/>{user===null&&<div className="empty"><h2>Чтение PDF</h2><p>Для доступа к файлу войдите в свой аккаунт.</p>
    <button onClick={()=>setLogin(true)}>Войти</button>{login&&<Auth close={()=>setLogin(false)}/>}</div>}</>;
  return <Reader key={id+':'+user.id+':'+attempt} id={id} uid={user.id} retry={()=>retry(x=>x+1)}/>;
}

function Reader({id,uid,retry}) {
  const [painted,onPaint]=useState(false),[revision,changed]=useState(0);
  const [doc,load]=useState(null), [book,setBook]=useState(null), [error,fail]=useState('');
  const [marks,setMarks]=useState([]),[notes,setNotes]=useState([]),[warning,warn]=useState('');
  const [cur,setCur]=useState(1),[field,setField]=useState('1'), [width,fit]=useState(0), [zoom,scale]=useState(1);
  const [panel,toggle]=useState(false),[all,showAll]=useState(false),[q,search]=useState('');
  const [selection,select]=useState(null),[placement,place]=useState(null), [modal,open]=useState(null), [saving,setSaving]=useState(false);
  const box=useRef(), oldStep=useRef(0), frame=useRef(0);
  const close=()=>open(null);
  const total=doc?.pdf.numPages||1;
  const w=Math.round(Math.min(900,width)*zoom), h=Math.round(w*(doc?.ratio||1.4)), step=h+16;
  useEffect(()=>{
    const c=new AbortController(), signal=c.signal;
    let task;
    // Never use a cached URL or bypass per-user storage policies.
    const source=async()=>{
      const b=lookupBook(uid,id)||await result(db.from('books').select('*').eq('id',id).abortSignal(signal).single());
      if(signal.aborted||!b.pdf_path)throw Error();
      setBook(b);
      const bucket=db.storage.from('pdfs');
      const signed=await bucket.createSignedUrl(b.pdf_path,3600);
      if(signal.aborted)throw Error();
      if(signed.data?.signedUrl)return {url:signed.data.signedUrl,disableStream:true,disableAutoFetch:true,rangeChunkSize:262144};
      const blob=await result(bucket.download(b.pdf_path));
      return {data:await blob.arrayBuffer()};
    };
    (async()=>{
      const [lib,src]=await Promise.all([import('pdfjs-dist/build/pdf'),source()]);
      if(signal.aborted)return;
      lib.GlobalWorkerOptions.workerSrc='/pdf.worker.min.js';
      task=lib.getDocument({...src,isEvalSupported:false});
      const pdf=await task.promise;
      if(signal.aborted)return;
      const last=read('progress.'+uid,[]).find(x=>String(x.id)===id);
      const n=pageNumber(new URLSearchParams(location.search).get('page')||last?.page,pdf.numPages);
      const base=(await pdf.getPage(n)).getViewport({scale:1});
      if(!signal.aborted){setCur(n);setField(String(n));load({lib,pdf,ratio:base.height/base.width})}
    })().catch(()=>{if(!signal.aborted)fail('Не удалось открыть PDF. Проверьте подключение и доступ к файлу.')});
    return ()=>{c.abort();task?.destroy();cancelAnimationFrame(frame.current)};
  },[id,uid]);
  useEffect(()=>{
    if(!doc)return;
    const el=box.current;
    const obs=new ResizeObserver(()=>fit(Math.max(100,el.clientWidth-(el.clientWidth<600?12:40))));
    obs.observe(el);return ()=>obs.disconnect();
  },[doc]);
  // Fetch nearby coordinates only after the first page is visible.
  // Request the whole searchable index without coordinates on demand.
  const block=Math.floor((cur-1)/10);
  const [index,setIndex]=useState(null);
  useEffect(()=>{
    if(!painted)return;
    const c=new AbortController();
    const range=[Math.max(1,block*10-4),block*10+16];
    for(const [table,set] of [['highlights',setMarks],['page_notes',setNotes]]){
      fetchRows(table,id,c.signal,uid,'*',range)
        .then(data=>{if(!c.signal.aborted)set(data)})
        .catch(()=>{if(!c.signal.aborted)warn('Не все записи удалось загрузить.')});
    }
    return ()=>c.abort();
  },[painted,id,uid,block,revision]);
  useEffect(()=>{
    if(!all||!painted)return;
    const c=new AbortController();
    setIndex(null);
    Promise.all([fetchRows('highlights',id,c.signal,uid,'id,page,title,text,color'),
      fetchRows('page_notes',id,c.signal,uid)])
      .then(([marks,notes])=>{if(!c.signal.aborted)setIndex({marks,notes})})
      .catch(()=>{if(!c.signal.aborted)warn('Не удалось загрузить записи всей книги.')});
    return ()=>c.abort();
  },[all,painted,id,uid,revision]);
  useLayoutEffect(()=>{
    if(!doc||!w)return;
    const el=box.current;
    const offset=oldStep.current?el.scrollTop/oldStep.current:cur-1;
    el.scrollTop=offset*step;
    oldStep.current=step;
  },[step,doc,w]);
  useEffect(()=>{
    if(doc&&book){remember(uid,book,{page:cur});history.replaceState(history.state,'','?page='+cur)}
    setField(String(cur));
  },[cur,book,doc,uid]);
  function go(number) {
    const n=pageNumber(number,total);
    if(box.current)box.current.scrollTop=(n-1)*step;
    setCur(n);setField(String(n));toggle(false);select(null);
  }
  function scroll(){
    cancelAnimationFrame(frame.current);
    frame.current=requestAnimationFrame(()=>{
      const el=box.current;
      if(el && selection)capture();
      if(el)setCur(pageNumber(1+Math.floor((el.scrollTop+Math.min(step*.45,el.clientHeight*.35))/step),total));
    });
  }
  function clearSelection(){
    select(null);window.getSelection()?.removeAllRanges();
  }
  function capture(){
    const s=window.getSelection();
    if(!s?.rangeCount||s.isCollapsed)return select(null);
    const r=s.getRangeAt(0), el=r.startContainer.parentElement?.closest('.textLayer');
    if(!el||!box.current?.contains(el)||!el.contains(r.endContainer))return select(null);
    const text=s.toString().trim();
    if(!text)return select(null);
    const b=el.getBoundingClientRect();
    const rects=selectionRects(r.getClientRects(),b);
    if(!rects.length)return select(null);
    const bounds=r.getBoundingClientRect(), view=box.current.getBoundingClientRect();
    if(bounds.bottom<view.top || bounds.top>view.bottom)return select(null);
    const center=(bounds.left+bounds.right)/2;
    const inset=Math.min(161,window.innerWidth/2);
    const above=bounds.top-76;
    place({left:Math.max(inset,Math.min(window.innerWidth-inset,center)),
      top:above>view.top?above:Math.min(view.bottom-66,bounds.bottom+17)});
    select({page:+el.closest('[data-page]').dataset.page,rects,text:text.slice(0,1500)});
  }
  useEffect(()=>{
    let timer;
    function change(){clearTimeout(timer);timer=setTimeout(capture,120)}
    function escape(e){if(e.key==='Escape'&&!document.querySelector('dialog[open]'))clearSelection()}
    document.addEventListener('selectionchange',change);
    document.addEventListener('keydown',escape);
    window.addEventListener('resize',change);
    return ()=>{
      clearTimeout(timer);
      document.removeEventListener('selectionchange',change);
      document.removeEventListener('keydown',escape);
      window.removeEventListener('resize',change);
    };
  },[]);
  async function mark(color,annotate){
    if(saving||!selection)return;
    setSaving(true);
    try{
      const data=await result(db.from('highlights').insert({...selection,color,book_id:+id}).select().single());
      changed(x=>x+1);setMarks(old=>[data,...old]);window.getSelection()?.removeAllRanges();select(null);
      if(annotate)open({page:data.page,hid:data.id});
    }catch{warn('Не удалось сохранить выделение.');toggle(true)}finally{setSaving(false)}
  }
  async function remove(item){
    const hl=item.table==='highlights';
    if(!confirm(hl?'Удалить выделение и связанные с ним заметки?':'Удалить заметку?'))return;
    try{
      await result(db.from(item.table).delete().eq('id',item.id).select('id').single());
      changed(x=>x+1);
      if(hl)setMarks(old=>old.filter(m=>m.id!==item.id));
      setNotes(old=>old.filter(n=>hl?n.highlight_id!==item.id:n.id!==item.id));
    }catch{warn('Не удалось удалить запись.')}
  }
  const byPage=useMemo(()=>indexBy(marks,'page'),[marks]);
  const recordMarks=all?(index?.marks||[]):marks;
  const recordNotes=all?(index?.notes||[]):notes;
  const byId=useMemo(()=>new Map(recordMarks.map(m=>[m.id,m])),[recordMarks]);
  const records=useMemo(()=>[
    ...recordMarks.map(m=>({...m,table:'highlights'})),
    ...recordNotes.map(n=>({...n,table:'page_notes',text:byId.get(n.highlight_id)?.text}))
  ].sort((a,b)=>a.page-b.page),[recordMarks,recordNotes,byId]);
  const items=records.filter(n=>all?matches(q,n.text,n.title,n.body):n.page===cur);
  const start=painted?Math.max(1,cur-1):cur, end=!painted?cur:Math.min(total,cur+Math.min(6,Math.ceil((box.current?.clientHeight||1000)/step)+1));
  return <div className={'viewer'+(panel?' expanded':'')}>
    <ReaderHeader book={book}>
      <button className="icon" title="Добавить закладку" disabled={!doc} onClick={()=>open({bm:cur})}><Icon name="bookmark"/></button>
      <button className="icon" title="Добавить заметку" disabled={!doc} onClick={()=>open({page:cur})}><Icon name="note"/></button>
      <button className="panelBtn" aria-expanded={panel} onClick={()=>toggle(!panel)}>Записи</button>
    </ReaderHeader>
    {error?<Failure message={error} retry={retry}/>:!doc?<div className="empty" role="status"><Icon name="book" size={32}/><p>{book?'Загружаем страницу…':'Открываем книгу…'}</p></div>:<>
      <div className="workspace">
        <div className="canvasBox" ref={box} onScroll={scroll} onMouseUp={capture} tabIndex={0} aria-label="Страницы PDF">
          {!!w&&<div style={{width:w,margin:'0 auto'}}>
            <div style={{height:(start-1)*step}}/>
            {Array.from({length:end-start+1},(_,i)=><Page key={start+i} {...doc} n={start+i} width={w} height={h} onPaint={onPaint} marks={byPage.get(start+i)}/>)}
            <div style={{height:(total-end)*step}}/>
          </div>}
        </div>
        <aside className="panel">
          <div className="row spread"><h2>Записи</h2><button className="icon panelBtn" onClick={()=>toggle(false)} title="Закрыть"><Icon name="close"/></button></div>
          <div className="row segments"><button aria-pressed={!all} className={!all?'':'ghost'} onClick={()=>showAll(false)}>Стр. {cur}</button><button aria-pressed={all} className={all?'':'ghost'} onClick={()=>showAll(true)}>Вся книга</button></div>
          {all?<input type="search" value={q} placeholder="Поиск по записям" onChange={e=>search(e.target.value)}/>:<button className="outline" onClick={()=>open({page:cur})}><Icon name="plus"/>Новая заметка</button>}
          {warning&&<Failure message={warning} retry={retry}/>}
          {all&&!index&&!warning?<p role="status">Загружаем записи…</p>:!items.length&&<p>{all&&q?'Совпадений нет.':'Выделите текст на странице, чтобы отметить цитату цветом или добавить к ней заметку.'}</p>}
          {items.map(n=><article key={n.table+n.id} className="annotation" style={{borderLeftColor:safeColor(n.color||byId.get(n.highlight_id)?.color||'#7bb39e')}}>
            <button className="jump" onClick={()=>go(n.page)}>Стр. {n.page} ↗</button>
            {n.title&&<h3>{n.title}</h3>}{n.text&&<p dir="auto">{n.text}</p>}{n.body&&<div dir="auto">{n.body}</div>}
            <div className="row">
              {n.table==='highlights'&&<button className="icon" title="К цитате" onClick={()=>open({page:n.page,hid:n.id})}><Icon name="plus"/></button>}
              <button className="icon" title="Редактировать" onClick={()=>open(n.table==='highlights'?{hl:n}:{page:n.page,n})}><Icon name="note"/></button>
              <button className="icon" title="Удалить" onClick={()=>remove(n)}><Icon name="trash"/></button>
            </div>
          </article>)}
        </aside>
      </div>
      <footer className="row pager">
        <button className="icon" disabled={cur<=1} onClick={()=>go(cur-1)} title="Назад"><Icon name="left"/></button>
        <form className="row" onSubmit={e=>{e.preventDefault();go(field)}}><input aria-label="Страница" value={field} inputMode="numeric" onFocus={e=>e.target.select()} onChange={e=>setField(e.target.value.replace(/\D/g,''))} onBlur={()=>{if(+field!==cur)go(field||cur)}}/> / {total}</form>
        <button className="icon" disabled={cur===total} onClick={()=>go(cur+1)} title="Вперёд"><Icon name="right"/></button>
        <button className="icon" disabled={zoom<=.75} onClick={()=>scale(zoom-.25)} title="Уменьшить"><Icon name="minus"/></button>
        <button className="ghost" title="По ширине" onClick={()=>scale(1)}>{zoom*100}%</button>
        <button className="icon" disabled={zoom>=3} onClick={()=>scale(zoom+.25)} title="Увеличить"><Icon name="plus"/></button>
      </footer>
    </>}
    {selection&&<div className="marker row" style={placement} role="group" aria-label="Выделение текста" onMouseDown={e=>e.preventDefault()}>
      {colors.map((c,i)=><button disabled={saving} className="icon" key={c} title={['Жёлтый','Зелёный','Розовый','Синий'][i]} onClick={()=>mark(c,false)} style={{"--swatch":c}}><span/></button>)}
      <button disabled={saving} className="makeNote" onClick={()=>mark(colors[0],true)}><Icon name="note" size={16}/>Заметка</button>
      <button disabled={saving} className="icon" title="Снять выделение" onClick={clearSelection}><Icon name="close"/></button>
    </div>}
    {modal?.bm&&<Bookmark book={book} page={modal.bm} close={close}/>}
    {modal?.hl&&<Editor title="Выделение" close={close} fields={[[ 'title','Заголовок',modal.hl.title]]} save={async v=>{
      const m=await result(db.from('highlights').update(v).eq('id',modal.hl.id).select().single());
      changed(x=>x+1);setMarks(old=>old.map(x=>m.id===x.id?m:x));
    }}/>}
    {modal?.page&&<Editor title={'Заметка · стр. '+modal.page} close={close} fields={[[ 'title','Заголовок',modal.n?.title],['body','Текст',modal.n?.body]]} save={async v=>{
      const n=modal.n;
      const data=await result((n?db.from('page_notes').update(v).eq('id',n.id):db.from('page_notes').insert({...v,page:modal.page,book_id:+id,highlight_id:modal.hid||null})).select().single());
      changed(x=>x+1);setNotes(old=>n?old.map(x=>x.id===n.id?data:x):[data,...old]);
    }}/>}
  </div>;
}
