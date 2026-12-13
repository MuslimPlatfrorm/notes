'use client';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabase as db } from '../lib/supabase';
import { result, rows } from './data.mjs';

const paths = {
  books:'M4 4v16M8 4v16M12 6v14M15 4l5 15',
  note:'M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-9M9 15l1-4L19 2l3 3-9 9z',
  bookmark:'M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1z',
  heart:'M12 21S2 15 2 8.5a5.5 5.5 0 0 1 10-3.1 5.5 5.5 0 0 1 10 3.1C22 15 12 21 12 21Z',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6',
  close:'M6 6l12 12M6 18 18 6', plus:'M4 12h16M12 4v16', minus:'M4 12h16',
  moon:'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  user:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 1 1 16 0',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',
  sort:'M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4',
  right:'M9 5l7 7-7 7', left:'M15 5l-7 7 7 7', arrow:'M4 12h16m-6-6 6 6-6 6',
  back:'M20 12H4m6-6-6 6 6 6', trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  layers:'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'
};
export function Icon({name, size=19, filled=false}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={filled?'currentColor':'none'} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
export function Brand() {
  return <Link className="brand" href="/">
    <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <path d="M1 10Q11 10 19 18V35Q11 28 1 29ZM39 10Q29 10 21 18V35Q29 28 39 29Z" fill="currentColor"/>
      <path d="M5 5Q15 6 20 14Q25 6 35 5M5 33Q12 33 17 36M35 33Q28 33 23 36" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
      <path fill="#cb8b37" d="M20 0Q21 5 25 6Q21 7 20 11Q19 7 15 6Q19 5 20 0"/>
    </svg>Переплёт</Link>;
}
export function Theme() {
  const [night,set] = useState(false);
  useEffect(()=>set(document.documentElement.dataset.theme==='night'),[]);
  return <button className="icon" title={night?'Светлая тема':'Тёмная тема'} onClick={()=>{
    const value = night?'light':'night';
    document.documentElement.dataset.theme=value;
    try{localStorage.setItem('reader.theme',value)}catch{}
    set(!night);
  }}><Icon name={night?'sun':'moon'} size={21}/></button>;
}

const Session = createContext(undefined);
export const useUser = () => useContext(Session);
export function SessionProvider({children}) {
  const [user,set] = useState();
  useEffect(()=>{
    const {data} = db.auth.onAuthStateChange((_,s)=>set(s?.user || null));
    return ()=>data.subscription.unsubscribe();
  },[]);
  return <Session.Provider value={user}>{children}</Session.Provider>;
}

export function Modal({title,close,children,busy=false}) {
  const ref = useRef();
  useEffect(()=>{
    const el=ref.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}}
    onClick={e=>{if(e.target===ref.current && !busy) close()}}>
    <div className="sheet"><div className="row spread"><h2>{title}</h2><button className="icon" disabled={busy} onClick={close} title="Закрыть"><Icon name="close"/></button></div>{children}</div>
  </dialog>;
}

export function Auth({close}) {
  const user=useUser();
  const [signup,toggle]=useState(false), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  async function submit(e) {
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const nickname=f.get('nick').trim(), password=f.get('password');
    if(!/^[a-zA-Z0-9_]{3,20}$/.test(nickname)) return setError('Никнейм должен содержать от 3 до 20 латинских букв, цифр или знаков _.');
    setError(''); setBusy(true);
    try {
      const email=nickname.toLowerCase()+'@users.notes-site.app';
      const data=await result(signup ? db.auth.signUp({email,password,options:{data:{nickname}}}) : db.auth.signInWithPassword({email,password}));
      if(data.session) close();
      else setError('Вход не выполнен. Проверьте настройки подтверждения почты у администратора.');
    }catch(err){
      setError(/already registered/i.test(err.message)?'Этот никнейм занят.': /Invalid login/i.test(err.message)?'Проверьте никнейм и пароль.':'Не удалось войти. Проверьте подключение и повторите попытку.');
    }finally{setBusy(false)}
  }
  return <Modal title={user?'Профиль':signup?'Создать аккаунт':'Войти в Переплёт'} close={close} busy={busy}>
    {user?<div className="stack"><b>{user.user_metadata?.nickname || user.email?.split('@')[0]}</b>
      <button disabled={busy} onClick={async()=>{setBusy(true);try {await result(db.auth.signOut({scope:'local'}));close()}catch{setError('Не удалось выйти. Попробуйте ещё раз.')}finally{setBusy(false)}}}>Выйти на этом устройстве</button></div>:
      <form className="stack" onSubmit={submit}>
        <p>Сохраняйте свои книги, цитаты и заметки в личном кабинете.</p>
        <label>Никнейм<input name="nick" required autoComplete="username" placeholder="Латинские буквы, цифры и _"/></label>
        <label>Пароль<input name="password" type="password" required minLength={signup?8:1} placeholder={signup?'Минимум 8 символов':'Введите пароль'} autoComplete={signup?'new-password':'current-password'}/></label>
        <button disabled={busy}>{busy?'Подождите…':signup?'Зарегистрироваться':'Войти'}</button>
        <button className="ghost" type="button" disabled={busy} onClick={()=>{toggle(!signup);setError('')}}>{signup?'Уже есть аккаунт? Войти':'Создать аккаунт'}</button>
      </form>}
    {error && <p role="alert">{error}</p>}
  </Modal>;
}

export function Editor({title, fields, save, close, action='Сохранить'}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e){
    e.preventDefault();
    const values=Object.fromEntries([...new FormData(e.currentTarget)].map(([k,v])=>[k,v.trim()]));
    if(!Object.values(values).some(Boolean)) return setError('Заполните хотя бы одно поле.');
    setBusy(true);
    try{await save(values);close()}catch(err){setError('Не удалось сохранить. '+err.message)}finally{setBusy(false)}
  }
  return <Modal title={title} close={close} busy={busy}>
    <form className="stack" onSubmit={submit} onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault(); if(!busy)e.currentTarget.requestSubmit()}}}>
      {fields.map(([name,label,value])=><label key={name}>{label}{name==='body'?<textarea name={name} defaultValue={value||''} dir="auto" rows="6"/>:<input name={name} defaultValue={value||''} maxLength="160"/>}</label>)}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{busy?'Сохранение…':action}</button>
    </form>
  </Modal>;
}
export function Bookmark({book,page,passage,close}) {
  return <Editor title="Новая закладка" close={close} fields={[[ 'label','Название',page?'Страница '+page:passage.text.slice(0,65)],['group_name','Группа (необязательно)']]}
    save={v=>result(db.from('bookmarks').insert({...v,book_id:book.id,page:page||null,passage_id:passage?String(passage.id):null}))}/>;
}

export function ReaderHeader({book,children}) {
  return <header className="readerHead"><Link href="/" aria-label="Библиотека" className="ghost"><Icon name="back"/> <span>Библиотека</span></Link>
    <strong>{book?.title?.replace(/_/g,' ') || 'Чтение'}</strong>
    <div className="row">{children}<Theme/></div></header>;
}
export function Failure({message='Не удалось загрузить данные.',retry}) {
  return <div className="empty" role="alert"><p>{message}</p><button className="outline" onClick={retry}>Повторить</button></div>;
}
export const fetchRows = (table, id, signal, uid, fields='*')=>rows(()=>{
  if(!uid||uid==='guest')throw Error('Требуется вход.');
  let query=db.from(table).select(fields,{count:'exact'}).eq('user_id',uid);
  if(id) query=query.eq('book_id',id);
  return query.order('id',{ascending:false});
}, signal);
