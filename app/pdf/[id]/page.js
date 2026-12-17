'use client';
import { memo,useState,useRef,useEffect,useLayoutEffect,useMemo } from 'react';
import { useParams } from 'next/navigation';
import { supabase as db } from '../../../lib/supabase';
import { useUser,Auth,ReaderHeader,Bookmark,Editor,Modal,Theme,Icon,Failure,fetchRows } from '../../ui';
import { collapseMarks,matchingMark,eraseQuote,highlightRow,writePageNote,indexBy,matches,result,remember,read,pageNumber } from '../../data.mjs';

import {journal,put,selectRecords} from './journal.mjs';
import './notebook.css';
const palette=['Жёлтый','Зелёный','Розовый','Синий'];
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

function NoteCard({n,go,open,remove,color,paint,copy}){
  const [expanded,expand]=useState(false),[paletteOpen,setPalette]=useState(false);
  const quote=n.table==='highlights',text=cleanQuote(n.text);
  const long=(!n.attached?text.length:0)+(n.body?.length||0)>175||n.body?.split('\n').length>4;
  const edit=()=>open(quote?{page:n.page,hid:n.id,quote:text}:{page:n.page,n,quote:text});
  return <article data-mark={quote?n.id:undefined} className={'noteCard'+(long?' fold':'')+(expanded?' full':'')+(n.attached?' attached':'')} style={{'--accent':color}}>
    <div className="noteBar">
      <button className="jump" onClick={()=>go(n)} aria-label={'К странице '+n.page}>
        <Icon name={quote?'quote':'note'} size={15}/>{n.attached?'К цитате':'Стр. '+n.page}<Icon name="arrow" size={13}/>
      </button>
      {n.pending?<small role="status">Сохраняем…</small>:<>
        {quote&&<button className="icon tint" title="Изменить цвет" aria-label="Изменить цвет" aria-expanded={paletteOpen} onClick={()=>setPalette(!paletteOpen)}><span/></button>}
        <button className="cardEdit" onClick={edit}><Icon name="note" size={15}/>{quote?'Заметка':'Изменить'}</button>
        <button className="icon removeItem" title={quote?'Снять выделение':'Удалить заметку'} aria-label={quote?'Снять выделение':'Удалить заметку'} onClick={()=>remove(n)}><Icon name={quote?'erase':'trash'} size={17}/></button>
      </>}
    </div>
    {paletteOpen&&quote&&!n.pending&&<div className="colorRow">
      {colors.map((c,i)=><button className="icon tint" key={c} aria-label={palette[i]} aria-pressed={color===c} style={{'--accent':c}} onClick={()=>{setPalette(false);paint(n,c)}}><span>{color===c&&<Icon name="check" size={13}/>}</span></button>)}
      <button className="icon" title="Копировать цитату" onClick={()=>copy(text)}><Icon name="copy" size={17}/></button>
      {Object.hasOwn(n,'title')&&<button className="icon" title="Заголовок цитаты" onClick={()=>open({hl:n})}><Icon name="note" size={17}/></button>}
    </div>}
    {n.title&&<h3 dir="auto">{n.title}</h3>}
    {!n.attached&&text&&<p dir="auto" className="quoteBody">{text}</p>}
    {n.body&&<div className="entryBody" dir="auto">{n.body}</div>}
    {long&&<button className="expandQuote" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'Свернуть':'Показать полностью'}<Icon name="down" size={14}/></button>}
  </article>;
}

function WriteNote({model,close,save,identity}){
  const fragment=model.quote?Array.from(model.quote).reduce((a,c)=>Math.imul(a^c.codePointAt(0),16777619)>>>0,2166136261):'';
  const key='np.draft.'+identity+'.'+model.page+'.'+(model.n?'edit'+model.n.id:'new'+fragment);
  const [stamp]=useState(()=>String(Date.now())+Math.random());
  const [draft]=useState(()=>{try{
    const d=JSON.parse(sessionStorage.getItem(key));
    if(typeof d?.title==='string'&&typeof d?.body==='string')return d;
  }catch{}return null});
  const [title,name]=useState(model.values?.title??draft?.title??model.n?.title??'');
  const [body,type]=useState(model.values?.body??draft?.body??model.n?.body??'');
  const [stored,store]=useState(!!draft),[discard,ask]=useState(false);
  const dirty=title!==(model.n?.title||'')||body!==(model.n?.body||'');
  const input=useRef(),sheet=useRef();
  const forget=()=>{try{sessionStorage.removeItem(key)}catch{}};
  const committed=()=>{try{if(JSON.parse(sessionStorage.getItem(key))?.stamp===stamp)forget()}catch{}};
  useEffect(()=>{
    if(!dirty){forget();store(false);return}
    const persist=()=>{try{sessionStorage.setItem(key,JSON.stringify({title,body,stamp}));store(true)}catch{store(false)}};
    const t=setTimeout(persist,250);
    window.addEventListener('pagehide',persist);
    return ()=>{clearTimeout(t);window.removeEventListener('pagehide',persist)};
  },[dirty,title,body,key]);
  useEffect(()=>{
    const vv=window.visualViewport;
    const dialog=sheet.current.closest('dialog');
    const resize=()=>{if(vv){dialog.style.setProperty('--visible',vv.height+'px');dialog.style.setProperty('--offset',vv.offsetTop+'px')}};
    resize();vv?.addEventListener('resize',resize);vv?.addEventListener('scroll',resize);
    input.current.focus({preventScroll:true});
    return ()=>{vv?.removeEventListener('resize',resize);vv?.removeEventListener('scroll',resize)};
  },[]);
  const request=()=>discard?ask(false):dirty?ask(true):close();
  const ready=(body.trim()||title.trim())&&(!model.n||dirty);
  return <Modal title={model.n?'Изменить заметку':'Новая заметка'} subtitle={'Стр. '+model.page} kind="editSheet writing notebookEditor" icon="note" close={request}>
    <form ref={sheet} onSubmit={e=>{e.preventDefault();if(ready&&!discard){try{sessionStorage.setItem(key,JSON.stringify({title,body,stamp}))}catch{}
        save(model,{title:title.trim(),body:body.trim()},committed);close()}}}
      onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();e.currentTarget.requestSubmit()}}}>
      {model.quote&&<blockquote className="contextQuote" dir="auto">{model.quote}</blockquote>}
      <input aria-label="Заголовок" placeholder="Заголовок (необязательно)" value={title} dir="auto" maxLength={160} onChange={e=>{name(e.target.value);ask(false)}}/>
      <textarea data-initial ref={input} aria-label="Текст заметки" placeholder="Запишите мысль…" value={body} dir="auto" onChange={e=>{type(e.target.value);ask(false)}}/>
      {discard?<div className="dialogActions"><button type="button" className="ghost" onClick={()=>ask(false)}>Продолжить</button><button type="button" className="dangerAction" onClick={()=>{forget();close()}}>Сбросить текст</button></div>:
        <div className="dialogActions"><small>{dirty&&stored?'Черновик во вкладке':body.length+' зн.'}</small><button type="submit" disabled={!ready}><Icon name="check" size={17}/>Сохранить</button></div>}
    </form>
  </Modal>;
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
  const [selection,select]=useState(null),[placement,place]=useState(null), [modal,open]=useState(null);
  const box=useRef(), positionRef=useRef(null), frame=useRef(0);
  const close=()=>open(null);
  const total=doc?.pdf.numPages||1;
  const w=Math.round(Math.min(900,width)*zoom), h=Math.round(w*(doc?.ratio||1.4)), step=h+16;
  const [stats,setStats]=useState(null),startedAt=useRef(null);
  const [status,report]=useState('Открываем книгу…');
  const [saved,pick]=useState(null), [dragging,setDragging]=useState(false);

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
  const [filter,filterBy]=useState('all'),[newest,order]=useState(false);
  const [spot,point]=useState(null), [syncing,sync]=useState(0);
  const [errors,setErrors]=useState([]),[readyBlock,ready]=useState(-1);
  const [log]=useState(journal), seq=useRef(0), legacyBody=useRef(false);
  const listRef=useRef();
  const trouble=(message,action,label='Повторить')=>setErrors(old=>[...old,{message,action,label}]);
  useEffect(()=>{
    if(!syncing&&!errors.length)return;
    const guard=e=>{e.preventDefault();e.returnValue=''};
    window.addEventListener('beforeunload',guard);
    return ()=>window.removeEventListener('beforeunload',guard);
  },[syncing,errors.length]);
  useEffect(()=>{if(listRef.current)listRef.current.scrollTop=0},[q,filter,all,newest,all?null:cur]);
  // One shared update for page and book. No SELECT after a successful write.
  function patch(fn,temp=false){
    const release=log.change(fn,temp);
    setMarks(old=>fn({marks:old,notes:[]}).marks);
    setNotes(old=>fn({marks:[],notes:old}).notes);
    setIndex(old=>old&&fn(old));
    return release;
  }
  function refreshNotes(){
    warn('');setIndex(null);loadedBlock.current=-1;ready(-1);changed(x=>x+1);
  }
  // Fetch nearby coordinates only after the first page is visible.
  // Request the whole searchable index without coordinates on demand.
  const loadedBlock=useRef(-1);
  const block=Math.floor((cur-1)/10);
  const [index,setIndex]=useState(null);
  useEffect(()=>{
    if(!painted||index)return;
    const c=new AbortController();
    const range=[Math.max(1,block*10-4),block*10+16];
    const ticket=log.begin();
    Promise.all(['highlights','page_notes'].map(t=>fetchRows(t,id,c.signal,uid,'*',range)))
      .then(([marks,notes])=>{
        if(c.signal.aborted)return;
        const data=ticket.finish({marks,notes});
        loadedBlock.current=block;ready(block);
        setMarks(data.marks);setNotes(data.notes);
      }).catch(()=>{ticket.cancel();if(!c.signal.aborted)warn('Не удалось загрузить записи страницы.')});
    return ()=>{ticket.cancel();c.abort()};
  },[painted,id,uid,block,revision,!!index]);
  useEffect(()=>{
    if(!all||!painted||index)return;
    const c=new AbortController(),ticket=log.begin();
    Promise.all(['highlights','page_notes'].map(t=>fetchRows(t,id,c.signal,uid)))
      .then(([marks,notes])=>{if(!c.signal.aborted)setIndex(ticket.finish({marks,notes}))})
      .catch(()=>{ticket.cancel();if(!c.signal.aborted)warn('Не удалось загрузить записи всей книги.')});
    return ()=>{ticket.cancel();c.abort()};
  },[all,painted,id,uid,revision,!!index]);
  useEffect(()=>{
    if(!spot)return;
    const t=setTimeout(()=>point(null),2200);return ()=>clearTimeout(t);
  },[spot]);
  function jump(n){
    go(n.page);
    const m=n.table==='highlights'?n:byId.get(n.highlight_id);
    const r=m?.rects?.[0],el=box.current;
    if(!r||!el)return;
    point(m);
    el.scrollTop=(n.page-1)*step+Math.max(0,r.y*h-el.clientHeight*.32);
    el.scrollLeft=Math.max(0,r.x*w-el.clientWidth*.25);
  }
  async function copyText(text){
    try{await navigator.clipboard.writeText(text);notify('Цитата скопирована')}
    catch{notify('Нет доступа к буферу обмена')}
  }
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
    const inset=Math.min(166,view.width/2);
    const bottom=view.bottom-58;
    const above=bounds.top-59;
    place({left:Math.max(view.left+inset,Math.min(view.right-inset,center)),
      top:above>=view.top+4?above:bounds.bottom+60<=view.bottom?bounds.bottom+13:bottom});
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
    select({page:+el.closest('[data-page]').dataset.page,rects,full:text,text:text.slice(0,1500)});
  }
  async function copySelection(){
    try{
      await navigator.clipboard.writeText(cleanQuote(saved?.text||selection?.full||selection?.text));notify('Текст скопирован');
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
    function escape(e){if(e.key==='Escape'&&!document.querySelector('dialog[open]')){clearSelection();toggle(false)}}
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
  function mark(color,annotate,source={saved,selection}){
    const draft=source.selection;
    const target=source.saved||matchingMark(visibleMarks,draft,doc?.ratio);
    if(!target&&!draft||target?.pending)return;
    clearSelection();
    if(target&&annotate){open({page:target.page,hid:target.id,quote:target.text});return}
    if(target?.color===color)return;
    const temp='mark-'+(++seq.current);
    const row=target?{...target,color,pending:true}:{...highlightRow(id,draft,color),id:temp,pending:true};
    const apply=s=>({...s,marks:put(s.marks,row)});
    const release=patch(apply,true);
    sync(x=>x+1);
    const task=(async()=>{
      let actual=target;
      if(!actual&&(source.verify||(!index&&loadedBlock.current!==block))){
        const list=await fetchRows('highlights',id,new AbortController().signal,uid,'*',[draft.page,draft.page]);
        actual=matchingMark(collapseMarks(list.filter(m=>!erased.has(m.id)),doc?.ratio),draft,doc?.ratio);
      }
      let data;
      if(actual){
        const keys=actual.layerIds||[actual.id];
        const updated=await result(db.from('highlights').update({color}).in('id',keys)
          .eq('user_id',uid).eq('book_id',id).select());
        data=updated.find(m=>m.id===actual.id);
        if(!data)throw Error('Missing highlight');
      }else data=await result(db.from('highlights').insert({...highlightRow(id,draft,color),user_id:uid}).select().single());
      release();patch(s=>({...s,marks:put(s.marks,data,row.id)}));
      return data;
    })().catch(()=>{
      release();patch(s=>({...s,marks:target?put(s.marks,target):s.marks.filter(m=>m.id!==temp)}));
      if(!annotate)trouble('Цвет не сохранён',()=>mark(color,false,{...source,verify:true}));
      refreshNotes();return null;
    }).finally(()=>sync(x=>x-1));
    if(annotate)open({page:draft.page,temp,quote:draft.text,task});
  }
  async function saveNote(model,values,forget){
    const n=model.n,token=n?.id??'note-'+(++seq.current);
    const optimistic={...n,...values,id:token,page:model.page,highlight_id:n?.highlight_id??model.hid??model.temp??null,pending:true};
    const release=patch(s=>({...s,notes:put(s.notes,optimistic)}),true);
    if(filter==='highlights')filterBy('all');
    if(q&&!matches(q,values.title,values.body,model.quote,String(model.page)))search('');
    sync(x=>x+1);
    try{
      const parent=model.task?await model.task:null;
      if(model.task&&!parent)throw Error('quote');
      const valuesForDb=legacyBody.current?{body:[values.title,values.body].filter(Boolean).join('\n\n')}:values;
      const write=fields=>(n
        ?db.from('page_notes').update(fields).eq('id',n.id).eq('user_id',uid).eq('book_id',id)
        :db.from('page_notes').insert({...fields,user_id:uid,page:model.page,book_id:+id,highlight_id:parent?.id??model.hid??null})
      ).select().single();
      const data=await (legacyBody.current?result(write(valuesForDb)):writePageNote(write,values));
      if(!Object.hasOwn(data,'title'))legacyBody.current=true;
      release();patch(s=>({...s,notes:put(s.notes,data,token)}));forget?.();
      notify('Заметка сохранена');
    }catch(error){
      release();patch(s=>({...s,notes:n?put(s.notes,n):s.notes.filter(x=>x.id!==token)}));
      const lost=error.message==='quote';
      const reopen={...model,values,...(lost?{task:null,quote:null,temp:null}:{} )};
      trouble(lost?'Цитата не сохранена. Записать на страницу?':'Не удалось подтвердить сохранение',()=>open(reopen),'К тексту');
      refreshNotes();
    }finally{sync(x=>x-1)}
  }
  // Hide immediately in every view, including results arriving from earlier reads.
  const [erased,setErased]=useState(()=>new Set());
  const [undos,setUndos]=useState([]),[notice,notify]=useState('');
  const [restoring,restoreBusy]=useState(false);
  const recent=undos.at(-1);
  useEffect(()=>{
    if(!notice)return;
    const timeout=setTimeout(()=>notify(''),3600);
    return ()=>clearTimeout(timeout);
  },[notice]);
  useEffect(()=>{
    if(!recent||restoring||modal||selection||saved||notice)return;
    const timer=setTimeout(()=>setUndos([]),8000);
    return ()=>clearTimeout(timer);
  },[recent,restoring,modal,selection,saved,notice]);
  function remove(item){
    clearSelection();
    if(item.pending)return;
    if(item.table!=='highlights'){deleteNote(item);return}
    if([...notes,...(index?.notes||[])].some(n=>n.pending&&(item.layerIds||[item.id]).includes(n.highlight_id))){
      notify('Сначала дождитесь сохранения заметки');return;
    }
    if(erased.has(item.id))return;
    const ids=item.layerIds||[item.id];
    setErased(old=>new Set([...old,...ids]));
    const action={id:item.id};
    setUndos(old=>[...old,action]);
    notify('');
    sync(x=>x+1);
    const linked=[...notes,...(index?.notes||[])].filter(n=>ids.includes(n.highlight_id)).map(n=>n.id);
    action.linked=linked;
    action.done=eraseQuote(db,uid,id,item.id,ids).then(undo=>{
      patch(s=>({marks:s.marks.filter(m=>!ids.includes(m.id)),notes:s.notes.map(n=>ids.includes(n.highlight_id)?{...n,highlight_id:null}:n)}));
      return undo;
    }).catch(()=>{
      setErased(old=>{const next=new Set(old);for(const key of ids)next.delete(key);return next});
      setUndos(old=>old.filter(x=>x!==action));
      notify('Не удалось снять выделение');
      refreshNotes();
      return null;
    }).finally(()=>sync(x=>x-1));
  }
  async function undoErase(){
    if(!recent||restoring)return;
    restoreBusy(true);sync(x=>x+1);
    try{
      const restore=await recent.done;
      if(!restore)return;
      const row=await restore();
      if(recent.note)patch(s=>({...s,notes:put(s.notes,row)}));
      else patch(s=>({marks:put(s.marks,row),notes:s.notes.map(n=>recent.linked.includes(n.id)&&n.highlight_id==null?{...n,highlight_id:row.id}:n)}));
      setUndos(old=>old.filter(x=>x!==recent));
    }catch{notify('Не удалось отменить. Попробуйте ещё раз')}
    finally{restoreBusy(false);sync(x=>x-1)}
  }
  function deleteNote(n){
    const action={note:true,id:n.id};
    notify('');setUndos(old=>[...old,action]);sync(x=>x+1);
    const release=patch(s=>({...s,notes:s.notes.filter(r=>r.id!==n.id)}),true);
    action.done=result(db.from('page_notes').delete().eq('user_id',uid).eq('book_id',id).eq('id',n.id).select().single())
      .then(deleted=>{
        release();patch(s=>({...s,notes:s.notes.filter(r=>r.id!==n.id)}));
        return async()=>{
          const {body,title,page,highlight_id}=deleted;
          const parent=erasedRef.current.has(highlight_id)?null:highlight_id;
          return writePageNote(fields=>db.from('page_notes').insert({...fields,user_id:uid,book_id:+id,page,highlight_id:parent}).select().single(),{body,title});
        };
      }).catch(()=>{
        release();patch(s=>({...s,notes:put(s.notes,n)}));setUndos(old=>old.filter(a=>a!==action));
        notify('Удаление не подтверждено');refreshNotes();return null;
      }).finally(()=>sync(x=>x-1));
  }
  const erasedRef=useRef(erased);erasedRef.current=erased;
  const vicinity=useMemo(()=>index?index.marks.filter(m=>m.page>=block*10-4&&m.page<=block*10+16):marks,[index,marks,block]);
  const visibleMarks=useMemo(()=>collapseMarks(vicinity.filter(m=>!erased.has(m.id)),doc?.ratio),[vicinity,erased,doc]);
  const activeMark=(saved?visibleMarks.find(m=>m.id===saved.id):null)||matchingMark(visibleMarks,selection,doc?.ratio);
  const byPage=useMemo(()=>indexBy(visibleMarks.map(m=>({...m,rects:lineRects(m.rects,doc?.ratio)})),'page'),[visibleMarks,doc]);
  const recordMarks=useMemo(()=>all&&index?collapseMarks(index.marks.filter(m=>!erased.has(m.id)),doc?.ratio):visibleMarks,[all,index,visibleMarks,erased,doc]);
  const recordNotes=index?index.notes:notes;
  const byId=useMemo(()=>new Map(recordMarks.flatMap(m=>m.layerIds.map(k=>[k,m]))),[recordMarks]);
  const records=useMemo(()=>[
    ...recordMarks.map(m=>({...m,text:cleanQuote(m.text),table:'highlights'})),
    ...recordNotes.filter(n=>all||n.page===cur).map(n=>({...n,table:'page_notes',parent:byId.get(n.highlight_id)?.id,text:cleanQuote(byId.get(n.highlight_id)?.text)}))
  ].sort((a,b)=>a.page-b.page),[recordMarks,recordNotes,byId,all,cur]);
  const items=useMemo(()=>selectRecords(records,{q,all,cur,filter,newest},matches),[records,all,q,cur,filter,newest]);
  const loading=!warning&&(all?!index:!index&&readyBlock!==block);
  const related=activeMark?recordNotes.filter(n=>activeMark.layerIds.includes(n.highlight_id)):[];
  function writeFromMark(){
    if(related.length===1&&!related[0].pending){
      open({page:activeMark.page,n:related[0],quote:activeMark.text});clearSelection();
    }else if(related.length>1){
      clearSelection();showAll(false);filterBy('all');search('');toggle(window.matchMedia('(max-width:850px)').matches);
      requestAnimationFrame(()=>listRef.current?.querySelector('[data-mark="'+activeMark.id+'"]')?.scrollIntoView({block:'start'}));
    }else mark(colors[0],true);
  }
  const start=painted?Math.max(1,cur-1):cur, end=!painted?cur:Math.min(total,cur+Math.min(5,Math.ceil((box.current?.clientHeight||1000)/step)));
  return <div className={'viewer'+(panel?' expanded':'')}>
    <ReaderHeader book={book} more>
      {doc&&<button className="icon panelBtn" title="Заметки" aria-label="Заметки" aria-expanded={panel} onClick={()=>{clearSelection();toggle(!panel)}}><Icon name="note" size={19}/><span>Заметки</span></button>}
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
        <div className="canvasBox" inert={panel?'':undefined} ref={box} onScroll={scroll} onPointerDown={startDrag} onClick={tap} tabIndex={0} aria-label="Страницы PDF">
          {!!w&&<div style={{width:w,margin:'0 auto'}}>
            <div style={{height:(start-1)*step}}/>
            {Array.from({length:end-start+1},(_,i)=><Page key={start+i} {...doc} n={start+i} width={w} height={h} onPaint={onPaint} marks={byPage.get(start+i)} draft={selection?.page===start+i?selection.rects:null} handles={selection?.page===start+i?selection.handles:null} active={saved?.id??spot?.id}/>)}
            <div style={{height:(total-end)*step}}/>
          </div>}
        </div>
        {panel&&<button className="panelShade" aria-label="Вернуться к книге" onClick={()=>toggle(false)}/>}
        <aside className="panel" aria-label="Заметки к книге">
          <div className="bookTools">
            <div className="row spread noteTitle"><h2>Заметки</h2>
              <button className="writeNote" onClick={()=>{clearSelection();open({page:cur})}} aria-label="Новая заметка"><Icon name="plus" size={16}/>Написать</button>
              <button className="icon panelBtn" onClick={()=>toggle(false)} aria-label="Закрыть заметки"><Icon name="close"/></button>
            </div>
            <div className="row segments"><button aria-pressed={!all} onClick={()=>showAll(false)}>Стр. {cur}</button><button aria-pressed={all} onClick={()=>showAll(true)}>Вся книга</button></div>
            <div className="entry noteSearch"><Icon name="search" size={16}/><input aria-label="Поиск по заметкам" type="search" value={q} placeholder="Текст, цитата, страница" onChange={e=>search(e.target.value)}/></div>
            <div className="noteFilters">{[['all','Все'],['page_notes','Заметки'],['highlights','Цитаты']].map(([value,label])=><button key={value} aria-pressed={filter===value} onClick={()=>filterBy(value)}>{label}</button>)}
              <button className="orderBy" onClick={()=>order(!newest)} title="Сменить порядок">{newest?'Сначала новые':'По книге'}</button>
            </div>
          </div>
          <div className="bookList" ref={listRef}>
            {warning&&<Failure message={warning} retry={refreshNotes}/>}
            {loading&&<p role="status">Загружаем записи…</p>}
            {!loading&&!warning&&!items.length&&<div className="blankNotes"><Icon name="quote" size={27}/><p>{q||filter!=='all'?'Нет совпадений':'Выделите фразу в книге или запишите мысль к странице.'}</p>
              {!all&&<button className="ghost" onClick={()=>showAll(true)}>Посмотреть всю книгу</button>}
            </div>}
            {items.map(n=><NoteCard key={n.table+n.id} n={n} go={jump} open={open} remove={remove} paint={(m,c)=>mark(c,false,{saved:m})} copy={copyText} color={safeColor(n.color||byId.get(n.highlight_id)?.color||'#7bb39e')}/>)}
          </div>
        </aside>
      </div>
      <footer className="row pager" inert={panel?'':undefined}>
        <button className="icon" disabled={cur<=1} onClick={()=>go(cur-1)} title="Назад"><Icon name="left"/></button>
        <form className="row" onSubmit={e=>{e.preventDefault();go(field)}}><input aria-label="Страница" value={field} inputMode="numeric" onFocus={e=>e.target.select()} onChange={e=>setField(e.target.value.replace(/\D/g,''))} onBlur={()=>{if(+field!==cur)go(field||cur)}}/> / {total}</form>
        <button className="icon" disabled={cur===total} onClick={()=>go(cur+1)} title="Вперёд"><Icon name="right"/></button>
        {!modal?.options&&<div className="zoomButtons"><button className="icon" disabled={zoom<=.75} onClick={()=>scale(zoom-.25)} title="Уменьшить"><Icon name="minus"/></button>
        <button className="ghost" title="По ширине" onClick={()=>scale(1)}>{zoom*100}%</button>
        <button className="icon" disabled={zoom>=3} onClick={()=>scale(zoom+.25)} title="Увеличить"><Icon name="plus"/></button></div>}
      </footer>
    </>}
    {(saved||selection)&&!dragging&&!modal&&!panel&&<div className={'marker'+(touchMode?' docked':'')} style={touchMode?undefined:placement} role="group" aria-label="Выделение текста" onPointerDown={e=>{if(e.pointerType==='mouse')e.preventDefault()}} onMouseDown={e=>e.preventDefault()}>
      {colors.map((c,i)=>{
        const name=palette[i];
        const active=activeMark?.color===c;
        return <button disabled={!!activeMark?.pending} key={c} aria-label={name} aria-pressed={active} onClick={()=>mark(c,false)} style={{'--swatch':c}}>
          <span className="pigment">{active&&<Icon name="check" size={14}/>}</span>
        </button>
      })}
      <i aria-hidden="true"/>
      <button aria-label="Копировать" disabled={!(saved||selection).text} onClick={copySelection}><Icon name="copy" size={17}/></button>
      <button aria-label={related.length===1?'Изменить заметку':related.length?'Открыть заметки':'Заметка'} disabled={!!activeMark?.pending} onClick={writeFromMark}><Icon name="note" size={18}/></button>
      {activeMark&&<button className="rubber" aria-label="Убрать выделение" disabled={!!activeMark?.pending} onClick={()=>remove({...activeMark,table:'highlights'})}><Icon name="erase" size={19}/></button>}
      <i aria-hidden="true"/>
      <button aria-label={saved?'Закрыть палитру':'Отменить выделение'} onClick={clearSelection}><Icon name="close" size={17}/></button>
      {copyError&&<span role="alert" className="copyError">Нет доступа к буферу обмена</span>}
    </div>}
    {(errors.length>0||notice||recent||syncing>0)&&!selection&&!saved&&!modal&&<div className="readerToast" role="status">
      {errors.length?<><span>{errors[0].message}</span>
        <button onClick={()=>{errors[0].action();setErrors(x=>x.slice(1))}}>{errors[0].label}</button>
        <button aria-label="Скрыть ошибку" onClick={()=>setErrors(x=>x.slice(1))}><Icon name="close" size={15}/></button></>:
      recent?<><span>{restoring?'Возвращаем…':recent.note?'Заметка удалена':'Выделение снято'}</span>
        {!restoring&&<button onClick={undoErase}><Icon name="undo" size={16}/>Вернуть</button>}</>:
      <span>{syncing?'Сохраняем…':notice}</span>}
    </div>}
    {modal?.bm&&<Bookmark book={book} page={modal.bm} close={close}/>}
    {modal?.hl&&<Editor title="Заголовок цитаты" quote={modal.hl.text} close={close} fields={[[ 'title','Заголовок',modal.hl.title]]} save={async v=>{
      const m=await result(db.from('highlights').update(v).eq('id',modal.hl.id).select().single());
      patch(s=>({...s,marks:put(s.marks,m)}));
    }}/>}
    {modal?.page&&<WriteNote model={modal} close={close} identity={uid+'.'+id} save={saveNote}/>}
  </div>;
}
