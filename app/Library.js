'use client';
import { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import Link from 'next/link';
import { supabase as db } from '../lib/supabase';
import { Auth, Brand, Editor, ConfirmAction, Failure, Icon, Modal, Theme, useUser, fetchRows } from './ui';
import { collapseMarks, editionPath, openEdition, clean, groupBooks, href, matches, normalize, seriesTitle, read, result, rows, write } from './data.mjs';
import {prepareEngine,warmBook} from './pdfSource.mjs';
import {cacheBooks} from './catalog.mjs';
import {cleanQuote} from './selection.mjs';
import {accountName} from './account.mjs';
import Landscape from './Landscape';
import ImportBook from './ImportBook';

const tabs = {books:'Библиотека',note:'Заметки',bookmark:'Закладки'};
const filters = ['Все книги','Избранное','Мои книги'];
const sortNames = ['По названию','Сначала новые','По автору'];
const cache = new Map();

function EditionChoice({uid,books,login,ready}) {
  const book=books?.find(b=>b.owner_id===uid&&b.pdf_path===editionPath);
  const [busy,working]=useState(false),[error,fail]=useState(false);
  const lock=useRef(false);
  async function start(){
    if(uid==='guest')return login();
    if(lock.current)return;
    lock.current=true;working(true);fail(false);
    try{
      const get=()=>openEdition(db,uid);
      const b=await (navigator.locks?navigator.locks.request('only-bible:'+uid,get):get());
      if(b?.id){cache.delete(uid);location.assign(href(b));return}
      throw Error('book');
    }catch{fail(true);working(false);lock.current=false}
  }
  const label=<><Icon name="book" size={21}/><span><strong>Электронная версия</strong>
    <em>{busy?'Добавляем в «Мои книги»…':'Синодальный перевод · 7,3 МБ'}</em></span><Icon name="right" size={17}/></>;
  return <section className="edition">
    {book?<Link href={href(book)} prefetch={false} onPointerDown={()=>warmBook(uid,book,true)}>{label}</Link>:
      <button disabled={busy||!ready} onClick={start}>{label}</button>}
    {error?<p role="alert">Не удалось открыть издание. Попробуйте ещё раз.</p>:
      <p>Текст со сносками от <a href="https://only.bible/ru/downloads/rst-dc/" target="_blank" rel="noreferrer">Only Bible</a>. Своя нумерация страниц и отдельные заметки.{!book&&(uid==='guest'?' Войдите для чтения.':' При открытии появится в «Моих книгах».')}</p>}
    <h3>Оригинал по частям</h3>
  </section>;
}

export default function Home({initial=[]}) {
  const user=useUser();
  return <Library initial={initial} key={user?.id || 'guest'} uid={user?.id || 'guest'} user={user}/>;
}
function Library({user,uid,initial}) {
  const [books,setBooks]=useState(initial.length?initial:null), [error,setError]=useState(''), [retry,refresh]=useState(0);
  const [tab,setTab]=useState('books'), [filter,setFilter]=useState(0), [query,search]=useState('');
  const [modal,show]=useState(null), [list,setList]=useState(false), [sort,setSort]=useState(0);
  const [favorites,fav]=useState([]), [progress,setProgress]=useState([]), input=useRef();
  const close=()=>show(null);
  function changeTab(next) {
    setTab(next); search(''); setFilter(0);
  }
  useEffect(()=>{
    function onKey(e) {
      if(e.key==='/'&&!document.querySelector('dialog[open]')&& !/INPUT|TEXTAREA/.test(e.target.tagName)){
        e.preventDefault(); input.current?.focus();
      }
    }
    function sync(){changeTab(tabs[location.hash.slice(1)]?location.hash.slice(1):'books')}
    sync(); setList(read('view',false)); fav(read('favorites.'+uid,[])); setProgress(read('progress.'+uid,[]));
    window.addEventListener('hashchange',sync);window.addEventListener('keydown',onKey);
    return ()=>{window.removeEventListener('hashchange',sync);window.removeEventListener('keydown',onKey)};
  },[uid]);
  const ready=user!==undefined;
  useEffect(()=>{
    if(!ready)return;
    for(const key of cache.keys())if(key!==uid)cache.delete(key);
    const c=new AbortController();
    setError('');
    if(cache.has(uid))setBooks(cache.get(uid));
    rows(()=>db.from('books').select('*',{count:'exact'}).order('title').order('id'),c.signal)
      .then(data=>{if(!c.signal.aborted){cache.set(uid,data);cacheBooks(uid,data);setBooks(data)}})
      .catch(()=>{if(!c.signal.aborted)setError('Не удалось обновить библиотеку. Проверьте подключение.')});
    return ()=>c.abort();
  },[ready,uid,retry]);
  const term=useDeferredValue(query);
  const groups=useMemo(()=>groupBooks(books||[]).map(g=>({...g,
    terms:g.parts.map(b=>normalize([g.name,b.title,b.author].join(' ')))
  })),[books]);
  const visible=useMemo(()=>{
    const words=normalize(term).split(' '), liked=new Set(favorites);
    return groups.filter(g=>{
      if(filter===1&&!liked.has(g.key))return false;
      if(filter===2&&!g.first.owner_id)return false;
      return !term||g.terms.some(line=>words.every(w=>line.includes(w)));
    }).sort((a,b)=>sort===1?b.first.id-a.first.id:sort===2?(a.first.author||'').localeCompare(b.first.author||'','ru'):a.name.localeCompare(b.name,'ru'));
  },[term,groups,filter,favorites,sort]);
  const byBook=useMemo(()=>new Map(books?.map(b=>[b.id,b])),[books]);
  const last=progress.find(r=>byBook.has(r.id));
  const recent=last && byBook.get(last.id);
  useEffect(()=>{
    if(!user||tab!=='books')return;
    const auto=recent?.pdf_path;
    const timer=setTimeout(()=>{
      if(document.visibilityState!=='visible')return;
      if(auto)warmBook(uid,recent);
      else if(modal?.parts)prepareEngine();
    },250);
    return ()=>clearTimeout(timer);
  },[user,uid,tab,recent,modal]);
  function intent(book){
    if(!user||!book?.pdf_path)return {prefetch:false};
    return {
      prefetch:true,
      onPointerEnter:prepareEngine,onFocus:prepareEngine,
      onPointerDown:e=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey)warmBook(uid,book,true)},
      onClick:e=>{if(!e.metaKey&&!e.ctrlKey)warmBook(uid,book,true)}
    };
  }
  function toggleFav(key){
    const next=favorites.includes(key)?favorites.filter(x=>x!==key):[...favorites,key];
    fav(next);write('favorites.'+uid,next);
  }
  const remove=book=>show({deleting:book});
  async function deleteBook(book) {
    try{
      await result(db.from('books').delete().eq('id',book.id).eq('owner_id',uid).select('id').single());
      cacheBooks(null);cache.delete(uid);setBooks(old=>old.filter(b=>b.id!==book.id));close();
      for(const [bucket,path] of [['pdfs',book.pdf_path],['covers',book.cover_path]]){
        if(path?.startsWith(uid+'/'))await result(db.storage.from(bucket).remove([path]));
      }
    }catch{setError('Не удалось завершить удаление книги или её файлов. Обновите список.')}
  }
  return <>
    <header className="top"><div className="container bar">
      <Brand/>
      <nav>{Object.entries(tabs).map(([key,title])=><a href={'#'+key} key={key} aria-current={tab===key?'page':undefined}><Icon name={key}/>{title}</a>)}</nav>
      <div className="row profile"><Theme/><button onClick={()=>show('auth')}><Icon name="user"/><span>{user?accountName(user):'Войти'}</span></button></div>
    </div></header>
    <main className="container">
      <section className="hero">
        <Landscape/>
        <div className="intro">
          <h1>{tabs[tab]}</h1>
          <div className="search"><Icon name="search" size={22}/>
            <input ref={input} value={query} aria-label="Поиск" onChange={e=>search(e.target.value)}
              placeholder={tab==='books'?'Найти книгу, автора или серию':tab==='note'?'Поиск по тексту, цитатам и книгам':'Найти закладку, группу или книгу'}/>
            {query?<button className="icon" title="Очистить" onClick={()=>{search('');input.current.focus()}}><Icon name="close"/></button>:<kbd>/</kbd>}
          </div>
        </div>
      </section>
      {error&&<Failure message={error} retry={()=>refresh(x=>x+1)}/>}
      {tab==='books'?<>
        {recent&&!query&&filter===0&&<Link href={href(recent,last)} className="resume" {...intent(recent)}><Icon name="book"/><b>Продолжить</b><span>{clean(recent.title)} · {last.page?'Стр. '+last.page:'К последней главе'}</span><Icon name="arrow"/></Link>}
        <div className="tools row spread">
          <div className="row filters">{filters.map((name,i)=> <button key={i} aria-pressed={i===filter} onClick={()=>i===2&&!user?show('auth'):setFilter(i)}>
            {i===1&&<Icon name="heart" size={17}/>}{name}{i===0&&books&&<small>{groups.length}</small>}</button>)}</div>
          <div className="row options">
            <SortMenu sort={sort} setSort={setSort}/>
            <div className="switch">{['grid','list'].map((name,i)=><button className="icon" key={name} title={i?'Список':'Сетка'} aria-pressed={list===!!i} onClick={()=>{setList(!!i);write('view',!!i)}}><Icon name={name}/></button>)}</div>
            {user&&<button onClick={()=>show('add')}><Icon name="plus"/>Добавить книгу</button>}
          </div>
        </div>
        {!books&&!error?<Loading/>:books&&!visible.length?<div className="empty"><Icon name={filter===1?'heart':'book'} size={34}/>
          <h2>{query?'Ничего не найдено':filter===1?'Здесь будут избранные книги':'На полке пока пусто'}</h2>
          <p>{query?'Попробуйте другое название или имя автора.':filter===1?'Нажмите на сердце рядом с обложкой. Избранное хранится в этом браузере.':'Добавьте PDF или текст в свою библиотеку.'}</p>
          <button className="outline" onClick={()=>{setFilter(0);search('')}}>Все книги</button></div>:
          <div className={list?'catalog asList':'catalog'}>
            {visible.map((g,i)=>{
              const series=g.parts.length>1, b=g.first, liked=favorites.includes(g.key);
              const body=<><Cover group={g} priority={i<3}/>
                <div className="caption"><div><h2>{g.name}</h2><p>{b.author==='анонимный'?'Автор не указан':b.author||'Автор не указан'}</p></div><span className="go"><Icon name={series?'right':'arrow'}/></span></div></>;
              return <article key={g.key} className="card">
                {series?<button className="openBook" onClick={()=>show(g)}>{body}</button>:<Link href={href(b)} className="openBook" {...intent(b)}>{body}</Link>}
                <button className="icon like" aria-pressed={liked} title={liked?'Убрать из избранного':'В избранное на этом устройстве'} onClick={()=>toggleFav(g.key)}><Icon name="heart" filled={liked}/></button>
                {!series&&user&&b.owner_id===uid&&<button className="icon remove" title="Удалить книгу" onClick={()=>remove(b)}><Icon name="trash" size={17}/></button>}
              </article>;
            })}
          </div>}
      </>:!user?<div className="empty"><Icon name={tab} size={34}/><h2>{tab==='note'?'Личные заметки':'Ваши закладки'}</h2><p>Войдите, чтобы вернуться к сохранённым фрагментам книг.</p><button onClick={()=>show('auth')}>Войти</button></div>:
        <Collection key={tab} tab={tab} query={query} books={books} uid={uid}/>}
      {modal?.deleting&&<ConfirmAction title="Удалить книгу?" close={close} accept={()=>deleteBook(modal.deleting)}>
        «{clean(modal.deleting.title)}» и все её заметки и закладки будут удалены без возможности восстановления.
      </ConfirmAction>}
      {modal==='auth'&&<Auth close={close}/>}
      {modal==='add'&&user&&<ImportBook uid={uid} close={close} added={b=>{
        cache.delete(uid);setBooks(old=>[b,...(old||[])]);search('');setFilter(2);refresh(x=>x+1);close();
      }}/>}
      {modal?.parts&&<Modal title={modal.name} close={close} icon="layers" subtitle={normalize(modal.name)==='библия'?'':'Выберите часть для чтения'}><div className="stack parts">
        {normalize(modal.name)==='библия'&&modal.first.owner_id===null&&<EditionChoice uid={uid} books={books} login={()=>show('auth')} ready={ready}/>}
        {modal.parts.map((b,i)=><div key={b.id} className="row">
          <Link className="part" href={href(b)} {...intent(b)}><small>{b.part||i+1}</small><span>{clean(b.title)}</span><Icon name="right"/></Link>
          {user&&b.owner_id===uid&&<button className="icon" title="Удалить часть" onClick={()=>remove(b)}><Icon name="trash"/></button>}
        </div>)}</div></Modal>}
    </main>
  </>;
}
function SortMenu({sort,setSort}) {
  const [open,setOpen]=useState(false), root=useRef(), trigger=useRef();
  useEffect(()=>{
    if(!open)return;
    const dismiss=e=>{if(!root.current?.contains(e.target))setOpen(false)};
    document.addEventListener('pointerdown',dismiss);
    root.current.querySelector('[aria-checked=true]')?.focus({preventScroll:true});
    return ()=>document.removeEventListener('pointerdown',dismiss);
  },[open]);
  function close(){setOpen(false);trigger.current.focus({preventScroll:true})}
  function keys(e){
    if(e.key==='Escape'&&open){e.preventDefault();close();return}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    if(!open)return setOpen(true);
    const options=[...root.current.querySelectorAll('[role=menuitemradio]')];
    const i=options.indexOf(document.activeElement);
    options[e.key==='Home'?0:e.key==='End'?options.length-1:(i+(e.key==='ArrowDown'?1:-1)+options.length)%options.length].focus();
  }
  return <div ref={root} className="sortMenu" onKeyDown={keys} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
    <button className="sort" type="button" aria-label={'Сортировка · '+sortNames[sort]} ref={trigger} aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <Icon name="sort" size={17}/><span>{sortNames[sort]}</span><Icon name="down" size={15}/>
    </button>
    {open&&<div role="menu" aria-label="Сортировка">{sortNames.map((s,i)=>
      <button key={s} role="menuitemradio" aria-checked={sort===i} tabIndex={-1} onClick={()=>{setSort(i);close()}}>{s}{sort===i&&<Icon name="check" size={17}/>}</button>)}</div>}
  </div>;
}
function Cover({group:g,priority}) {
  const [failed,fail]=useState(false);
  const b=g.first, series=g.parts.length>1;
  const path=!b.owner_id&&g.parts.find(p=>p.cover_path)?.cover_path;
  const url=path&&db.storage.from('covers').getPublicUrl(path).data.publicUrl;
  return <div className="stage">
    <span className="tag">{series?<><Icon name="layers" size={15}/>{g.parts.length} {new Intl.PluralRules('ru').select(g.parts.length)==='few'?'части':'частей'}</>:b.pdf_path?'PDF':'Текст'}</span>
    <div className={'volume'+(series?' series':'')}>
      {url&&!failed?<img src={url} alt="" decoding="async" loading={priority?'eager':'lazy'} onError={()=>fail(true)}/>:<div className="cloth"><Icon name="book" size={32}/><b>{g.name.slice(0,55)}</b></div>}
    </div>
  </div>;
}
function Loading(){return <div className="catalog" role="status" aria-label="Загрузка"><i/><i/><i/></div>}

function Collection({tab,query,books,uid}) {
  const bm=tab==='bookmark';
  const [items,set]=useState(null), [failed,fail]=useState([]), [reload,retry]=useState(0), [edit,open]=useState(null);
  useEffect(()=>{
    const c=new AbortController();
    const tables=bm?['bookmarks']:['notes','page_notes','highlights'];
    Promise.allSettled(tables.map(t=>fetchRows(t,null,c.signal,uid,t==='highlights'?'id,book_id,page,title,text,created_at,rects':'*')))
      .then(results=>{
        if(c.signal.aborted)return;
        fail(tables.filter((_,i)=>results[i].status==='rejected'));
        set(results.flatMap((r,i)=>(tables[i]==='highlights'?collapseMarks(r.value||[]):r.value||[]).map(x=>({...x,table:tables[i]}))).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)));
      });
    return ()=>c.abort();
  },[bm,reload,uid]);
  const [group,select]=useState('');
  if(!items||!books)return <Loading/>;
  const byId=new Map(books.map(b=>[b.id,b]));
  const groups=[...new Set(items.map(n=>n.group_name).filter(Boolean))];
  const visible=items.filter(n=>{
    const b=byId.get(n.book_id);
    return b&&(!group||group===n.group_name)&&matches(query,n.label,n.group_name,cleanQuote(n.text),n.title,n.body,b.title,seriesTitle(b),b.author);
  });
  function exportFile(){
    const text=visible.map(n=>[clean(byId.get(n.book_id).title),n.page?'Стр. '+n.page:'Абзац № '+n.passage_id,n.title,n.text,n.body].filter(Boolean).join('\n')).join('\n\n');
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));a.download='notes.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }
  return <section className="collection">
    {failed.length>0&&<Failure message="Часть записей недоступна. Проверьте подключение и настройку таблиц." retry={()=>retry(x=>x+1)}/>}
    <div className="row spread"><h2>{bm?'Закладки':'Заметки и выделения'} · {visible.length}</h2>
      {!bm&&!!visible.length&&<button className="outline" onClick={exportFile}><Icon name="download"/>Скачать TXT</button>}
      {bm&&groups.length>0&&<select aria-label="Группа" value={group} onChange={e=>select(e.target.value)}><option value="">Все группы</option>{groups.map(g=><option key={g}>{g}</option>)}</select>}
    </div>
    {!visible.length&&!failed.length&&<p className="empty">{query?'Совпадений нет.':'Откройте книгу и сохраните первый фрагмент.'}</p>}
    {visible.map(n=><div className="record" key={n.table+n.id}>
      <Link prefetch={false} onPointerDown={()=>warmBook(uid,byId.get(n.book_id),true)} href={href(byId.get(n.book_id),n)}><small>{clean(byId.get(n.book_id).title)} {n.page?' · стр. '+n.page:''} {n.group_name&&' · '+n.group_name}</small>
        <h3>{n.title||n.label||(bm?'Закладка':'')}</h3><p dir="auto">{n.body||cleanQuote(n.text)}</p></Link>
      {bm&&<><button className="icon" title="Изменить" onClick={()=>open(n)}><Icon name="note"/></button>
        <button className="icon" title="Удалить" onClick={()=>open({deleting:n})}><Icon name="trash"/></button></>}
    </div>)}
    {edit?.deleting&&<ConfirmAction title="Удалить закладку?" close={()=>open(null)} accept={async()=>{
      await result(db.from('bookmarks').delete().eq('user_id',uid).eq('id',edit.deleting.id).select('id').single());select('');retry(x=>x+1);
    }}>{edit.deleting.label||'Закладка'} будет удалена. Текст книги и заметки сохранятся.</ConfirmAction>}
    {edit&&!edit.deleting&&<Editor title="Изменить закладку" close={()=>open(null)} fields={[[ 'label','Название',edit.label],['group_name','Группа',edit.group_name]]} save={async v=>{await result(db.from('bookmarks').update(v).eq('id',edit.id).select('id').single());select('');retry(x=>x+1)}}/>}
  </section>;
}
