'use client';
import { memo,useState,useRef,useEffect,useLayoutEffect,useMemo } from 'react';
import { useParams } from 'next/navigation';
import { supabase as db } from '../../../lib/supabase';
import { useUser,Auth,ReaderHeader,Bookmark,Editor,Modal,Theme,Icon,Failure,fetchRows } from '../../ui';
import { highlightRow,writePageNote,indexBy,matches,result,remember,read,pageNumber } from '../../data.mjs';

const colors=['#ffe14d','#8de07a','#ff9fcb','#7cc6ff'];
import {connectPdf,clearPdf,previewFor} from '../../pdfSource.mjs';
import {selectionRects,cleanQuote,lineRects,containsPoint,bindTouch} from '../../selection.mjs';
const safeColor=c=>/^#[\da-f]{6}$/i.test(c)?c:colors[0];

function ReaderRetry({message,onRetry,page}){
  return <div role="alert" className={page?'sheetProblem':'opening bookProblem'}>
    <p>{message}</p>
    <button type="button" className="tryBook" onClick={onRetry} aria-label={page?'Повторить загрузку страницы '+page:'Повторить загрузку книги'}>
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 5v6h-6M20 11a8.2 8.2 0 1 0-1.6 6"/>
      </svg>
      Повторить
    </button>
  </div>
}

function Opening({status}){
  return <div className="opening" role="status" aria-live="polite">
    <div className="turnScene" aria-hidden="true">
      <i className="spark"/><i className="spark"/><i className="spark"/>
      <div className="miniBook">
        <span className="binding"/><span className="ribbon"/>
        <b className="leaf leftLeaf"/><b className="leaf rightLeaf"/>
        {[0,1,2].map(i=><b className="leaf turning" style={{'--delay':(i*.36)+'s'}} key={i}/>)}
      </div>
    </div>
    <p>{status}</p>
  </div>
}

const Page=memo(function Page({lib,pdf,n,width,height,marks,onPaint,draft,active,handles}) {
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
      canvas.className='pageReady';
      onPaint(true);
      layer.style.setProperty('--total-scale-factor',vp.scale);
      layer.style.setProperty('--scale-factor',vp.scale);
      const content=await page.getTextContent();
      if(dead)return;
      textTask=lib.renderTextLayer({textContentSource:content,container:layer,viewport:vp});
      await textTask.promise;
      if(!dead)page.cleanup();
    })().catch(()=>{if(!dead)fail(true)});
    return ()=>{dead=true;render?.cancel();textTask?.cancel();canvas.width=0;host.replaceChildren()};
  },[pdf,n,width,height,attempt,lib]);
  return <div className="slot" style={{width,height:height+16}}>
    <div className="page" data-page={n} style={{width,height}}>
      <div ref={box}/>
      {error&&<ReaderRetry page={n} message={'Не удалось открыть страницу '+n+'.'} onRetry={()=>{fail(false);retry(x=>x+1)}}/>}
      {marks?.map(m=>m.rects.map((r,i)=><Line key={m.id+'-'+i} r={r} color={safeColor(m.color)} active={active===m.id}/>))}
      {handles?.map((p,i)=><span key={'handle'+i} className="grip" aria-hidden="true" data-handle={i} style={{left:p.x*100+'%',top:p.y*100+'%'}}/>)}
      {draft?.map((r,i)=><Line key={'draft-'+i} r={r} color="#80cab4" active/>)}
    </div>
  </div>;
});
function Line({r,color,active}){
  return <div className={'highlight'+(active?' live':'')} style={{left:r.x*100+'%',top:(r.y-r.h*.06)*100+'%',width:r.w*100+'%',height:r.h*112+'%',backgroundColor:color}}/>;
}

function NoteCard({n,go,open,remove,color}){
  const [expanded,expand]=useState(false);
  const quote=n.table==='highlights',text=cleanQuote(n.text);
  const long=(text.length+(n.body?.length||0)>145)||(n.body?.split('\n').length>4);
  return <article className={'noteCard'+(long?' fold':'')+(expanded?' full':'')} style={{'--accent':color}}>
    <div className="noteBar">
      <button className="jump" onClick={()=>go(n.page)} title="Перейти к странице">
        <Icon name={quote?'quote':'note'} size={15}/>Стр. {n.page}<Icon name="arrow" size={13}/>
      </button>
      {quote&&<button className="icon" title="Добавить заметку к цитате" onClick={()=>open({page:n.page,hid:n.id})}><Icon name="plus" size={17}/></button>}
      {(!quote||Object.hasOwn(n,'title'))&&<button className="icon" title={quote?'Изменить заголовок':'Редактировать заметку'} onClick={()=>open(quote?{hl:n}:{page:n.page,n})}><Icon name="note" size={16}/></button>}
      <button className="icon eraseMark" title={quote?'Убрать выделение':'Удалить заметку'} onClick={()=>remove(n)}><Icon name={quote?'erase':'trash'} size={17}/></button>
    </div>
    {n.title&&<h3>{n.title}</h3>}
    {text&&<p dir="auto" className="quoteBody">{text}</p>}
    {n.body&&<div className="entryBody" dir="auto">{n.body}</div>}
    {long&&<button className="expandQuote" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'Свернуть':'Показать полностью'}<Icon name="down" size={14}/></button>}
  </article>;
}

export default function PdfBook(){
  const {id}=useParams(),user=useUser();
  const [attempt,retry]=useState(0), [login,setLogin]=useState(false);
  if(!user)return <><ReaderHeader/>{user===null&&<div className="empty"><h2>Чтение PDF</h2><p>Для доступа к файлу войдите в свой аккаунт.</p>
    <button onClick={()=>setLogin(true)}>Войти</button>{login&&<Auth close={()=>setLogin(false)}/>}</div>}</>;
  return <Reader key={id+':'+user.id+':'+attempt} id={id} uid={user.id} retry={()=>retry(x=>x+1)}/>;
}

function Reader({id,uid,retry}) {
  const [preview,setPreview]=useState(()=>previewFor(uid,id));
  useEffect(()=>{
    if(!preview)return;
    const timeout=setTimeout(()=>setPreview(null),8500);
    return ()=>clearTimeout(timeout);
  },[preview]);
  const previewTime=useRef(null),beginTime=useRef(performance.now());
  const [painted,onPaint]=useState(false),[revision,changed]=useState(0);
  const [doc,load]=useState(null), [book,setBook]=useState(null), [error,fail]=useState('');
  const [marks,setMarks]=useState([]),[notes,setNotes]=useState([]),[warning,warn]=useState('');
  const [cur,setCur]=useState(1),[field,setField]=useState('1'), [width,fit]=useState(0), [zoom,scale]=useState(1);
  const [panel,toggle]=useState(false),[all,showAll]=useState(false),[q,search]=useState('');
  const [selection,select]=useState(null),[placement,place]=useState(null), [modal,open]=useState(null), [saving,setSaving]=useState(false);
  const box=useRef(), positionRef=useRef(null), frame=useRef(0);
  const close=()=>open(null);
  const total=doc?.pdf.numPages||1;
  const w=Math.round(Math.min(900,width)*zoom), h=Math.round(w*(doc?.ratio||1.4)), step=h+16;
  const [stats,setStats]=useState(null),startedAt=useRef(null);
  const [status,report]=useState('Открываем книгу…');
  const [saved,pick]=useState(null), [dragging,setDragging]=useState(false);
  const [failedMark,setFailedMark]=useState(null);
  const [pendingRemove,askRemove]=useState(null);
  const touch=useRef(null),[copyError,copyFail]=useState(false),[touchMode,setTouch]=useState(false);
  const startPos=useRef(null),selFrame=useRef(0), lastPointer=useRef(null);
  useEffect(()=>{
    const c=new AbortController(), signal=c.signal;
    const failed=()=>{
      if(!signal.aborted)fail('Не удалось получить страницу. Проверьте соединение и повторите попытку.');
    };
    (async()=>{
      startedAt.current=performance.now();
      const {lib,pdf,started}=await connectPdf(uid,id,signal,setBook,report,failed);
      if(signal.aborted)return;
      if(started&&performance.now()-started<120000)startedAt.current=started;
      const last=read('progress.'+uid,[]).find(x=>String(x.id)===id);
      const n=pageNumber(new URLSearchParams(location.search).get('page')||last?.page,pdf.numPages);
      const base=(await pdf.getPage(n)).getViewport({scale:1});
      if(!signal.aborted){
        startPos.current=n;setCur(n);setField(String(n));
        load({lib,pdf,ratio:base.height/base.width});
      }
    })().catch(failed);
    return ()=>{c.abort();cancelAnimationFrame(frame.current)};
  },[id,uid]);
  useEffect(()=>{
    if(!doc)return;
    const el=box.current;
    const release=bindTouch(el,touch,select,clearSelection,setDragging,lastPointer);
    const obs=new ResizeObserver(()=>fit(Math.max(100,el.clientWidth-(el.clientWidth<600?12:40))));
    const mode=window.matchMedia('(max-width:850px)');
    const onMode=()=>{toggle(false);clearSelection()};
    mode.addEventListener('change',onMode);
    obs.observe(el);return ()=>{release();obs.disconnect();mode.removeEventListener('change',onMode)};
  },[doc]);
  useEffect(()=>{
    if(!painted||!doc||!startedAt.current)return;
    const time=((performance.now()-startedAt.current)/1000).toFixed(2);
    startedAt.current=null;
    setStats({time,preview:previewTime.current,label:doc.pdf.info?.(cur)||'Оригинал PDF'});
  },[painted,doc,cur]);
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
    cancelAnimationFrame(frame.current);
    const anchor=positionRef.current;
    // The browser may already have clamped scrollTop to the smaller document.
    // Reconstruct from the last stable page coordinate, never from that clamped value.
    const offset=startPos.current?startPos.current-1:anchor?.position??cur-1;
    el.scrollTop=offset*step;
    positionRef.current={position:offset,step};
    if(painted)startPos.current=null;
  },[step,doc,w,painted]);
  useEffect(()=>{
    if(doc&&book&&painted){remember(uid,book,{page:cur});history.replaceState(history.state,'','?page='+cur)}
    setField(String(cur));
    if(!painted||!doc?.pdf.remember)return;
    const timer=setTimeout(()=>doc.pdf.remember(cur,box.current?.querySelector('[data-page="'+cur+'"] canvas.pageReady')),350);
    return ()=>clearTimeout(timer);
  },[cur,book,doc,uid,painted]);
  function go(number) {
    const n=pageNumber(number,total);
    positionRef.current={position:n-1,step};
    if(box.current)box.current.scrollTop=(n-1)*step;
    startPos.current=null;setCur(n);setField(String(n));toggle(false);clearSelection();
  }
  function scroll(){
    pick(null);cancelAnimationFrame(frame.current);
    frame.current=requestAnimationFrame(()=>{
      const el=box.current;
      if(touch.current)clearSelection();else if(el && selection)capture();
      if(el&&!startPos.current&&positionRef.current?.step===step){
        positionRef.current.position=el.scrollTop/step;
        setCur(pageNumber(1+Math.floor((el.scrollTop+Math.min(step*.45,el.clientHeight*.35))/step),total));
      }
    });
  }
  function clearSelection(){
    touch.current=null;copyFail(false);setDragging(false);
    select(null);pick(null);window.getSelection()?.removeAllRanges();
  }
  function position(bounds){
    if(!box.current)return;
    const view=box.current.getBoundingClientRect();
    const center=(bounds.left+bounds.right)/2;
    const inset=Math.min(191,window.innerWidth/2);
    const above=bounds.top-73;
    place({left:Math.max(inset,Math.min(window.innerWidth-inset,center)),
      top:Math.max(view.top+3,above>view.top?above:Math.min(view.bottom-66,bounds.bottom+14))});
  }
  function capture(){
    if(touch.current)return;
    const s=window.getSelection();
    if(!s?.rangeCount||s.isCollapsed)return select(null);
    const r=s.getRangeAt(0), el=r.startContainer.parentElement?.closest('.textLayer');
    if(!el||!box.current?.contains(el)||!el.contains(r.endContainer))return select(null);
    const text=cleanQuote(s.toString());
    if(!text)return select(null);
    const b=el.getBoundingClientRect();
    const rects=selectionRects(r.getClientRects(),b);
    if(!rects.length)return select(null);
    const bounds=r.getBoundingClientRect(), view=box.current.getBoundingClientRect();
    if(bounds.bottom<view.top || bounds.top>view.bottom)return select(null);
    position(bounds);
    pick(null);
    select({page:+el.closest('[data-page]').dataset.page,rects,text:text.slice(0,1500)});
  }
  async function copySelection(){
    try{
      await navigator.clipboard.writeText(cleanQuote((saved||selection).text));
      clearSelection();
    }catch{copyFail(true)}
  }
  function startDrag(e){
    setTouch(e.pointerType==='touch');
    if(e.pointerType==='touch')box.current.dataset.touch='true';
    else{delete box.current.dataset.touch;if(touch.current)clearSelection()}
    pick(null);
    lastPointer.current=[e.clientX,e.clientY];
    if(e.pointerType==='mouse')setDragging(true);
  }
  function tap(e){
    const from=lastPointer.current;
    if(!from||Math.hypot(e.clientX-from[0],e.clientY-from[1])>5||!window.getSelection()?.isCollapsed)return;
    const el=e.target.closest('[data-page]');
    if(!el)return;
    const b=el.getBoundingClientRect();
    const page=Number(el.dataset.page), x=(e.clientX-b.left)/b.width,y=(e.clientY-b.top)/b.height;
    const hit=byPage.get(page)?.find(m=>containsPoint(m.rects,x,y));
    if(hit){
      select(null);pick(hit);
      const row=hit.rects.find(r=>containsPoint([r],x,y));
      position({left:e.clientX,right:e.clientX,top:b.top+row.y*b.height,bottom:b.top+(row.y+row.h)*b.height});
    }
  }
  useEffect(()=>{
    function change(){cancelAnimationFrame(selFrame.current);selFrame.current=requestAnimationFrame(capture)}
    function escape(e){if(e.key==='Escape'&&!document.querySelector('dialog[open]'))clearSelection()}
    function end(){if(!touch.current){setDragging(false);change()}}
    function reset(){if(touch.current)clearSelection();else{pick(null);change()}}
    document.addEventListener('selectionchange',change);
    document.addEventListener('keydown',escape);
    window.addEventListener('pointerup',end);
    window.addEventListener('pointercancel',end);
    window.addEventListener('resize',reset);
    return ()=>{
      cancelAnimationFrame(selFrame.current);
      document.removeEventListener('selectionchange',change);
      document.removeEventListener('keydown',escape);
      window.removeEventListener('pointerup',end);
      window.removeEventListener('pointercancel',end);
      window.removeEventListener('resize',reset);
    };
  },[]);
  async function mark(color,annotate,source={saved,selection}){
    const target=source.saved,draft=source.selection;
    if(saving||(!target&&!draft))return;
    if(target&&annotate){
      open({page:target.page,hid:target.id});clearSelection();return;
    }
    if(target&&target.color===color){clearSelection();return}
    setSaving(true);
    try{
      const data=await result((target?db.from('highlights').update({color}).eq('id',target.id).eq('user_id',uid).eq('book_id',id):
        db.from('highlights').insert(highlightRow(id,draft,color))).select().single());
      setFailedMark(null);
      changed(x=>x+1);setMarks(old=>[data,...old.filter(m=>m.id!==data.id)]);clearSelection();
      if(annotate)open({page:data.page,hid:data.id});
    }catch(error){
      const reason=error?.code==='42501'||error?.code==='PGRST301'
        ?'Проверьте, что вы вошли в аккаунт и у вас есть доступ к книге.'
        :'Проверьте соединение и повторите сохранение.';
      setFailedMark({source,color,annotate,reason});
    }finally{setSaving(false)}
  }
  function remove(item){clearSelection();askRemove(item)}
  async function confirmRemove(){
    if(saving||!pendingRemove)return;
    const item=pendingRemove,hl=item.table==='highlights';
    setSaving(true);
    try{
      // Retain notes as independent page notes even on installations with ON DELETE CASCADE.
      if(hl)await result(db.from('page_notes').update({highlight_id:null}).eq('user_id',uid).eq('book_id',id).eq('highlight_id',item.id));
      await result(db.from(item.table).delete().eq('user_id',uid).eq('id',item.id).select('id').single());
      if(hl)setMarks(old=>old.filter(m=>m.id!==item.id));
      setNotes(old=>hl?old.map(n=>n.highlight_id===item.id?{...n,highlight_id:null}:n):old.filter(n=>item.id!==n.id));
      changed(x=>x+1);
    }catch{warn('Не удалось удалить запись. Обновите список.');toggle(true)}
    finally{setSaving(false);askRemove(null)}
  }
  const byPage=useMemo(()=>indexBy(marks.map(m=>({...m,rects:lineRects(m.rects,doc?.ratio)})),'page'),[marks,doc]);
  const recordMarks=all?(index?.marks||[]):marks;
  const recordNotes=all?(index?.notes||[]):notes;
  const byId=useMemo(()=>new Map(recordMarks.map(m=>[m.id,m])),[recordMarks]);
  const records=useMemo(()=>[
    ...recordMarks.map(m=>({...m,text:cleanQuote(m.text),table:'highlights'})),
    ...recordNotes.map(n=>({...n,table:'page_notes',text:cleanQuote(byId.get(n.highlight_id)?.text)}))
  ].sort((a,b)=>a.page-b.page),[recordMarks,recordNotes,byId]);
  const items=records.filter(n=>all?matches(q,n.text,n.title,n.body):n.page===cur);
  const start=painted?Math.max(1,cur-1):cur, end=!painted?cur:Math.min(total,cur+Math.min(5,Math.ceil((box.current?.clientHeight||1000)/step)));
  return <div className={'viewer'+(panel?' expanded':'')}>
    <ReaderHeader book={book} more>
      {doc&&<button className="icon panelBtn" title="Заметки" aria-label="Заметки" aria-expanded={panel} onClick={()=>{clearSelection();toggle(!panel)}}><Icon name="note" size={20}/></button>}
      <button className="icon moreReader" aria-label="Ещё" title="Ещё" onClick={()=>{clearSelection();toggle(false);open({options:true})}}><Icon name="more" size={22}/></button>
    </ReaderHeader>
    {modal?.options&&<Modal title="Чтение" kind="readerOptions" subtitle={book?.title?.replace(/_/g,' ')} close={close}>
      <div className="readerMenu">
        {doc&&<button onClick={()=>open({bm:cur})}><Icon name="bookmark"/>Добавить закладку<small>Стр. {cur}</small></button>}
        {doc&&<button onClick={()=>open({page:cur})}><Icon name="note"/>Новая заметка</button>}
        <Theme label/>
      </div>
      {doc&&<div className="zoomLine"><span>Масштаб</span><div className="row">
        <button className="icon" disabled={zoom<=.75} onClick={()=>scale(zoom-.25)} title="Уменьшить"><Icon name="minus"/></button>
        <button className="ghost" title="По ширине" onClick={()=>scale(1)}>{zoom*100}%</button>
        <button className="icon" disabled={zoom>=3} onClick={()=>scale(zoom+.25)} title="Увеличить"><Icon name="plus"/></button>
      </div></div>}
      {stats&&<details className="readStats"><summary>Загрузка книги</summary>
        {stats.preview&&<p>Предпросмотр · {stats.preview} с</p>}
        <p>Первая отрисовка · {stats.time} с</p><p>{stats.label}</p>
      </details>}
    </Modal>}
    {preview&&!painted&&!error&&<div className="cachedPage" aria-label="Последняя открытая страница">
      <img alt={'Страница '+preview.page} src={preview.url} onError={()=>setPreview(null)} onLoad={()=>{previewTime.current=((performance.now()-beginTime.current)/1000).toFixed(2)}}/>
      <div role="status">{status}</div>
    </div>}
    {error?<ReaderRetry message={error} onRetry={()=>{clearPdf();retry()}}/>:!doc?preview?null:<Opening status={status}/>:<>
      <div className="workspace">
        <div className="canvasBox" ref={box} onScroll={scroll} onPointerDown={startDrag} onClick={tap} tabIndex={0} aria-label="Страницы PDF">
          {!!w&&<div style={{width:w,margin:'0 auto'}}>
            <div style={{height:(start-1)*step}}/>
            {Array.from({length:end-start+1},(_,i)=><Page key={start+i} {...doc} n={start+i} width={w} height={h} onPaint={onPaint} marks={byPage.get(start+i)} draft={selection?.page===start+i?selection.rects:null} handles={selection?.page===start+i?selection.handles:null} active={saved?.id}/>)}
            <div style={{height:(total-end)*step}}/>
          </div>}
        </div>
        <aside className="panel">
          <div className="row spread noteTitle"><h2>Заметки</h2><button className="icon panelBtn" onClick={()=>toggle(false)} title="Закрыть"><Icon name="close"/></button></div>
          <div className="row segments"><button aria-pressed={!all} onClick={()=>showAll(false)}>Стр. {cur}</button><button aria-pressed={all} onClick={()=>showAll(true)}>Вся книга</button></div>
          {all&&<div className="entry noteSearch"><Icon name="search" size={17}/><input aria-label="Поиск по заметкам" type="search" value={q} placeholder="Поиск по заметкам" onChange={e=>search(e.target.value)}/></div>}
          <button className="writeNote" onClick={()=>open({page:cur})}><Icon name="plus"/>Новая заметка</button>
          {warning&&<Failure message={warning} retry={retry}/>}
          {all&&!index&&!warning?<p role="status">Загружаем заметки…</p>:!items.length&&<div className="blankNotes"><Icon name="quote" size={27}/><p>{all&&q?'Совпадений нет.':'Выделите фразу в книге или добавьте заметку к странице.'}</p></div>}
          {items.map(n=><NoteCard key={n.table+n.id} n={n} go={go} open={open} remove={remove} color={safeColor(n.color||byId.get(n.highlight_id)?.color||'#7bb39e')}/>)}
        </aside>
      </div>
      <footer className="row pager">
        <button className="icon" disabled={cur<=1} onClick={()=>go(cur-1)} title="Назад"><Icon name="left"/></button>
        <form className="row" onSubmit={e=>{e.preventDefault();go(field)}}><input aria-label="Страница" value={field} inputMode="numeric" onFocus={e=>e.target.select()} onChange={e=>setField(e.target.value.replace(/\D/g,''))} onBlur={()=>{if(+field!==cur)go(field||cur)}}/> / {total}</form>
        <button className="icon" disabled={cur===total} onClick={()=>go(cur+1)} title="Вперёд"><Icon name="right"/></button>
        {!modal?.options&&<div className="zoomButtons"><button className="icon" disabled={zoom<=.75} onClick={()=>scale(zoom-.25)} title="Уменьшить"><Icon name="minus"/></button>
        <button className="ghost" title="По ширине" onClick={()=>scale(1)}>{zoom*100}%</button>
        <button className="icon" disabled={zoom>=3} onClick={()=>scale(zoom+.25)} title="Увеличить"><Icon name="plus"/></button></div>}
      </footer>
    </>}
    {(saved||selection)&&!dragging&&!modal&&!pendingRemove&&!failedMark&&(!panel||width>800)&&<div className={'marker row'+(touchMode?' docked':'')} style={touchMode?undefined:placement} role="group" aria-label="Выделение текста" onPointerDown={e=>{if(e.pointerType==='mouse')e.preventDefault()}} onMouseDown={e=>e.preventDefault()}>
      {colors.map((c,i)=><button disabled={saving} className="icon" key={c} title={['Жёлтый','Зелёный','Розовый','Синий'][i]} aria-pressed={saved?.color===c} onClick={()=>mark(c,false)} style={{"--swatch":c}}><span>{saved?.color===c&&<Icon name="check" size={15}/>}</span></button>)}
      {touchMode&&<button className="icon" disabled={saving} title="Копировать" aria-label="Копировать" onClick={copySelection}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"/></svg></button>}
      {copyError&&<span role="alert" className="copyError">Нет доступа к буферу обмена</span>}
      <button disabled={saving} className="makeNote" title="Заметка" onClick={()=>mark(colors[0],true)}><Icon name="note" size={16}/><span>Заметка</span></button>
      {saved&&<button className="icon eraseMark" disabled={saving} title="Убрать выделение" onClick={()=>remove({...saved,table:'highlights'})}><Icon name="erase"/></button>}
      <button disabled={saving} className="icon" title={saved?'Закрыть палитру':'Отменить выделение'} onClick={clearSelection}><Icon name="close"/></button>
    </div>}
    {failedMark&&<Modal title="Не удалось сохранить выделение" busy={saving} close={()=>setFailedMark(null)}>
      <p>{failedMark.reason}</p>
      <div className="dialogActions">
        <button className="ghost" disabled={saving} onClick={()=>setFailedMark(null)}>Закрыть</button>
        <button disabled={saving} onClick={()=>mark(failedMark.color,failedMark.annotate,failedMark.source)}>{saving?'Сохранение…':'Повторить'}</button>
      </div>
    </Modal>}
    {pendingRemove&&<Modal title={pendingRemove.table==='highlights'?'Убрать выделение?':'Удалить заметку?'} busy={saving} icon={pendingRemove.table==='highlights'?'erase':'trash'} close={()=>askRemove(null)}>
      <p>{pendingRemove.table==='highlights'?'Цвет и карточка цитаты исчезнут. Заметки к ней останутся на странице.':'Удалённую заметку нельзя будет восстановить.'}</p>
      <div className="dialogActions"><button className="ghost" disabled={saving} onClick={()=>askRemove(null)}>Отмена</button>
        <button disabled={saving} onClick={confirmRemove}>{pendingRemove.table==='highlights'?'Убрать выделение':'Удалить'}</button>
      </div>
    </Modal>}
    {modal?.bm&&<Bookmark book={book} page={modal.bm} close={close}/>}
    {modal?.hl&&<Editor title="Выделение" close={close} fields={[[ 'title','Заголовок',modal.hl.title]]} save={async v=>{
      const m=await result(db.from('highlights').update(v).eq('id',modal.hl.id).select().single());
      changed(x=>x+1);setMarks(old=>old.map(x=>m.id===x.id?m:x));
    }}/>}
    {modal?.page&&<Editor title={'Заметка · стр. '+modal.page} close={close} fields={[[ 'title','Заголовок',modal.n?.title],['body','Текст',modal.n?.body]]} save={async v=>{
      const n=modal.n;
      const data=await writePageNote(fields=>(n
        ?db.from('page_notes').update(fields).eq('id',n.id).eq('user_id',uid).eq('book_id',id)
        :db.from('page_notes').insert({...fields,page:modal.page,book_id:+id,highlight_id:modal.hid??null})
      ).select().single(),v);
      changed(x=>x+1);setNotes(old=>n?old.map(x=>x.id===n.id?data:x):[data,...old]);
    }}/>}
  </div>;
}
