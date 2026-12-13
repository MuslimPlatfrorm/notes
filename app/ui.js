'use client';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabase as db } from '../lib/supabase';
import { result, rows, missingTitle } from './data.mjs';

import {clearPdf,forgetSheet} from './pdfSource.mjs';
import {cacheBooks} from './catalog.mjs';
import {accountName,passwordIssue,authenticate,authMessage,credentials,isLegacy} from './account.mjs';

const paths = {
  copy:'M9 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2ZM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1',
  undo:'M9 5l-6 6 6 6M3 11h11a7 7 0 0 1 7 7v1',
  mail:'M3 5h18v14H3zM3 6l9 7 9-7',
  lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2zM7 10V7a5 5 0 0 1 10 0v3m-5 5v2',
  eye:'M2 12Q12 -3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  eyeOff:'M3 3l18 18M6 6Q3 8 2 12q6 9 14 6m-6-13q7-2 12 7l-3 4m-9-6a3 3 0 0 0 4 4',
  alert:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8v5m0 3v.1',
  logout:'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  more:'M5 12h.2M12 12h.2M19 12h.2M6 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0M20 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  erase:'M3 13 13 3a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L11 21H8l-5-5a2 2 0 0 1 0-3Zm5-5 8 8m-6 5h11',
  quote:'M4 13h6V6H3v7q0 4 5 6m7-6h6V6h-7v7q0 4 5 6',
  down:'M6 9l6 6 6-6',check:'M4 12l5 5L20 6',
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
    <svg width="40" height="40" viewBox="0 0 42 42" fill="none" aria-hidden="true">
      <path d="M2 9Q11 8 19 14V36Q11 30 2 31ZM22 14Q27 10 34 9L25 22 24 29 31 26 40 14V31Q31 30 22 36Z" fill="currentColor"/>
      <path d="M6 5Q15 5 20 11Q26 6 31 5M5 34Q13 34 18 38M24 38Q30 34 37 34" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
      <path d="M27 25l1-4L38 6q1.5-2 3 0 1 1 0 2L31 23Z" fill="#c38a37"/>
    </svg>На полях</Link>;
}
export function Theme({label=false}) {
  const [night,set] = useState(false);
  useEffect(()=>{
    const sync=()=>set(document.documentElement.dataset.theme==='night');
    sync();window.addEventListener('reader-theme',sync);
    return ()=>window.removeEventListener('reader-theme',sync);
  },[]);
  return <button className={label?'themeItem':'icon'} title={night?'Светлая тема':'Тёмная тема'} onClick={()=>{
    const value = night?'light':'night';
    document.documentElement.dataset.theme=value;
    try{localStorage.setItem('reader.theme',value)}catch{}
    set(!night);
  }}><Icon name={night?'sun':'moon'} size={21}/>{label&&(night?'Светлая тема':'Тёмная тема')}</button>;
}

const Session = createContext(undefined);
export const useUser = () => useContext(Session);
export function SessionProvider({children}) {
  const [user,set] = useState();
  useEffect(()=>{
    const {data} = db.auth.onAuthStateChange((event,s)=>{if(!s?.user){cacheBooks(null);clearPdf();forgetSheet()}set(s?.user || null)});
    return ()=>data.subscription.unsubscribe();
  },[]);
  return <Session.Provider value={user}>{children}</Session.Provider>;
}

export function Modal({title,close,children,busy=false,kind='',subtitle,icon='book'}) {
  const ref = useRef(), dismissal=useRef(false);
  useEffect(()=>{
    const el=ref.current, returnTo=document.activeElement;
    el.showModal();
    const initial=el.querySelector('[data-initial]');
    if(initial && window.matchMedia('(pointer:fine)').matches) initial.focus({preventScroll:true});
    return ()=>{
      el.close();
      if(returnTo?.isConnected) returnTo.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={ref} className={kind} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}}
    onPointerDown={e=>{dismissal.current=e.target===ref.current}}
    onClick={e=>{if(dismissal.current && e.target===ref.current && !busy) close()}}>
    <div className="sheet">
      <div className="dialogHead">
        {kind==='account'?<BooksArt/>:<div className="dialogIcon"><Icon name={icon} size={21}/></div>}
        <div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>
        <button type="button" className="icon dismiss" disabled={busy} onClick={close} title="Закрыть" aria-label="Закрыть"><Icon name="close"/></button>
      </div>
      {children}
    </div>
  </dialog>;
}

function BooksArt(){
  return <svg className="booksArt" viewBox="0 0 124 90" aria-hidden="true">
    <circle cx="65" cy="43" r="37" fill="#e8b966" opacity=".27"/>
    <circle cx="77" cy="30" r="15" fill="#efb15c"/>
    <g fill="#c68e42"><path d="M37 9q0 7 6 8-6 1-6 8-1-7-7-8 6-1 7-8m66 18q0 5 5 6-5 0-5 6-1-6-5-6 4-1 5-6M15 37q0 5 5 6-5 0-5 6-1-6-5-6 4-1 5-6"/></g>
    <path d="M9 78h106" stroke="#99763d" strokeLinecap="round"/>
    <g transform="translate(22 61)">
      <path d="M80 0H7Q0 0 0 8t7 8h73q-4-7 0-16" fill="#124c42"/>
      <path d="M79 3H38q-5 5 0 10h41q-2-5 0-10" fill="#ffedc8"/>
      <path d="M41 8h37M12 2v12m4-12v12m12-12v12" stroke="#c7a466"/>
      <path d="M54 6h7v16l-3.5-3-3.5 3Z" fill="#b85d40"/>
    </g>
    <path d="M31 48h68a6.5 6.5 0 0 1 0 13H31q3-6 0-13" fill="#bd663d"/>
    <path d="M32 50h51q4 5 0 9H32q1-5 0-9" fill="#fbdda7"/>
    <path d="M91 50v9m4-9v9" stroke="#f3c585"/>
    <g fill="#ffefcb" stroke="#236455" strokeWidth="2" strokeLinejoin="round">
      <path d="M62 50Q47 43 23 46l-5-16q21-2 44 14 22-16 44-14l-6 16q-20-3-38 4Z" fill="#367567"/>
      <path d="M62 47Q47 40 27 42l-4-16q22 1 39 15 14-13 37-15l-4 16q-19-2-33 5Z" strokeWidth="1.2"/>
      <path d="M62 47Q47 36 32 35l-3-15q19 2 33 21v6Z" strokeWidth="1"/>
    </g>
  </svg>;
}

function Profile({user,close,logout,busy,setBusy,error,setError}){
  const [mode,show]=useState('home'),[notice,announce]=useState(''),[visible,reveal]=useState(false);
  const [dark,setDark]=useState(()=>typeof document!=='undefined'&&document.documentElement.dataset.theme==='night');
  const legacy=isLegacy(user.email);
  const name=accountName(user)==='Профиль'?'Читатель':accountName(user);
  const initials=name.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toLocaleUpperCase('ru');
  const contact=legacy?'Вход по никнейму · '+user.email.split('@')[0]:user.email;
  const [draft,setDraft]=useState(name);
  function open(next){setError(null);announce('');reveal(false);show(next)}
  function theme(night){
    const value=night?'night':'light';
    document.documentElement.dataset.theme=value;
    try{localStorage.setItem('reader.theme',value)}catch{}
    window.dispatchEvent(new Event('reader-theme'));
    setDark(night);
  }
  async function save(e){
    e.preventDefault();
    if(busy)return;
    const f=new FormData(e.currentTarget);
    const invalid=message=>setError({message});
    setError(null);
    const display=draft.trim().replace(/\s+/g,' ');
    const current=f.get('current'), password=f.get('password');
    if(mode==='name'&&(!display||display.length>32))return invalid('Укажите имя до 32 символов.');
    if(mode==='password'){
      const problem=passwordIssue(current,password,f.get('repeat'));
      if(problem)return invalid(problem);
    }
    setBusy(true);
    try{
      if(mode==='name'){
        await result(db.auth.updateUser({data:{display_name:display}}));
        setDraft(display);
      }else{
        const auth=await result(db.auth.signInWithPassword({email:user.email,password:current}));
        if(auth?.user?.id!==user.id)return invalid('Не удалось подтвердить учётную запись.');
        await result(db.auth.updateUser({password,current_password:current}));
      }
      open('home');
      announce(mode==='name'?'Имя обновлено':'Пароль изменён');
    }catch(err){
      invalid(['invalid_credentials','invalid_password','current_password_invalid'].includes(err.code)?'Проверьте текущий пароль.':
        err.code==='same_password'?'Новый пароль должен отличаться от текущего.':authMessage(err));
    }finally{setBusy(false)}
  }
  const alert=error&&<p role="alert">{error.message}</p>;
  const passwordFields=[['current','Текущий пароль','current-password'],['password','Новый пароль','new-password'],['repeat','Повторите пароль','new-password']];
  return <Modal title={mode==='home'?'Мой профиль':mode==='name'?'Имя читателя':'Смена пароля'} close={close} kind="profileSheet" busy={busy} icon={mode==='password'?'lock':'user'}>
    {mode==='home'?<>
      <div className="identity">
        <div className="monogram">{initials}</div>
        <div><h3>{name}</h3><p>{contact}</p></div>
        <button className="icon" disabled={busy} title="Изменить имя" onClick={()=>{setDraft(name);open('name')}}><Icon name="note" size={18}/></button>
      </div>
      {notice&&<p className="savedMsg" role="status"><Icon name="check"/>{notice}</p>}
      <div className="settings">
        <button className="setting" disabled={busy} onClick={()=>open('password')}><Icon name="lock"/>Сменить пароль<Icon name="right" size={16}/></button>
        <div className="themeSetting">
          <div className="row"><Icon name={dark?'moon':'sun'}/>Оформление</div>
          <div className="segments" role="group" aria-label="Оформление">
            <button disabled={busy} aria-pressed={!dark} onClick={()=>theme(false)}>Светлое</button>
            <button disabled={busy} aria-pressed={dark} onClick={()=>theme(true)}>Тёмное</button>
          </div>
        </div>
      </div>
      {alert}
      <button disabled={busy} className="signout" onClick={logout}><Icon name="logout" size={18}/>Выйти на этом устройстве</button>
    </>:<form className="stack" onSubmit={save} onInput={()=>setError(null)}>
      {mode==='name'?<>
        <label>Как к вам обращаться?<input data-initial value={draft} maxLength={32} autoComplete="nickname" onChange={e=>setDraft(e.target.value)}/></label>
        <small>Это имя будет видно вам в библиотеке. Данные для входа останутся прежними.</small>
      </>:<>
        <input type="hidden" name="username" value={user.email} autoComplete="username"/>
        {passwordFields.map(([key,label,complete])=><label key={key}>{label}<input type={visible?'text':'password'} required name={key} autoComplete={complete} placeholder={key==='password'?'Не менее 8 символов':undefined}/></label>)}
        <label className="row"><input type="checkbox" checked={visible} onChange={e=>reveal(e.target.checked)}/>Показать пароли</label>
      </>}
      {alert}
      <div className="dialogActions"><button type="button" className="ghost" disabled={busy} onClick={()=>open('home')}>Назад</button><button disabled={busy}>{busy?'Сохраняем…':'Сохранить'}</button></div>
    </form>}
  </Modal>;
}

export function Auth({close}) {
  const user=useUser();
  const [signup,toggle]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(null);
  const [show,setShow]=useState(false),[confirm,setConfirm]=useState(''),[login,setLogin]=useState('');
  function switchMode(next){
    if(next===signup && !confirm) return;
    if(next && !login.includes('@'))setLogin('');
    setConfirm(''); toggle(next); setShow(false); setError(null);
  }
  async function submit(e) {
    e.preventDefault();
    if(busy)return;
    const form=e.currentTarget, f=new FormData(form);
    const input=credentials(f.get('login'),f.get('password'),signup);
    if(input.field) {
      setError(input);
      form.elements.namedItem(input.field).focus();
      return;
    }
    setLogin(f.get('login').trim());setError(null);setBusy(true);
    try {
      const state=await authenticate(db.auth,input,signup,location.origin+location.pathname);
      if(state==='signed-in')close();
      else setConfirm(input.email);
    }catch(err){
      setError({message:authMessage(err,isLegacy(input.email))});
    }finally{setBusy(false)}
  }
  async function logout(){
    setBusy(true);setError(null);
    try {await result(db.auth.signOut({scope:'local'}));close()}
    catch{setError({message:'Не удалось выйти. Попробуйте ещё раз.'})}
    finally{setBusy(false)}
  }
  const alert=error&&<p role="alert" id="auth-error"><Icon name="alert" size={17}/>{error.message}</p>;
  if(user)return <Profile {...{user,close,logout,busy,setBusy,error,setError}}/>;
  const title=confirm?'Проверьте почту':signup?'Новый аккаунт':'С возвращением';
  return <Modal title={title} close={close} busy={busy} kind="account" subtitle={confirm?'Подтверждение регистрации':signup?'Создайте личную библиотеку':'Войдите в свою библиотеку'}>
    {confirm?<div className="stack" role="status">
      <p>Если для регистрации нужно подтверждение, откройте письмо на <strong>{confirm}</strong> и перейдите по ссылке. Проверьте также папку «Спам».</p>
      <button onClick={()=>switchMode(false)}>Перейти ко входу <Icon name="arrow"/></button>
      <button className="ghost" onClick={()=>switchMode(true)}>Изменить почту</button>
    </div>:<>
      <div className="segments" role="group" aria-label="Действие">
        {['Вход','Регистрация'].map((label,i)=><button type="button" key={label} disabled={busy} aria-pressed={signup===!!i} onClick={()=>switchMode(!!i)}>{label}</button>)}
      </div>
      <form className="stack accountForm" noValidate onSubmit={submit} aria-busy={busy} onInput={()=>setError(null)}>
        <div>
          <label htmlFor="account-login">{signup?'Электронная почта':'Почта или никнейм'}</label>
          <div className="entry">
            <Icon name="mail"/>
            <input id="account-login" data-initial name="login" required readOnly={busy}
              type={signup?'email':'text'} inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={login} onChange={e=>setLogin(e.target.value)} placeholder={signup?'name@mail.ru':'Почта или прежний никнейм'}
              aria-invalid={error?.field==='login'} aria-describedby={error?.field==='login'?'auth-error':undefined}/>
          </div>
          {error?.field==='login'&&alert}
        </div>
        <div>
          <label htmlFor="account-password">Пароль</label>
          <div className="entry">
            <Icon name="lock"/>
            <input key={String(signup)} id="account-password" name="password" type={show?'text':'password'} required readOnly={busy}
              minLength={signup?8:1} placeholder={signup?'Не менее 8 символов':'Введите пароль'} autoComplete={signup?'new-password':'current-password'}
              aria-invalid={error?.field==='password'} aria-describedby={error?.field==='password'?'auth-error':undefined}/>
            <button type="button" className="icon" aria-label={show?'Скрыть пароль':'Показать пароль'} title={show?'Скрыть пароль':'Показать пароль'} onClick={()=>setShow(!show)}><Icon name={show?'eyeOff':'eye'}/></button>
          </div>
          {error?.field==='password'&&alert}
        </div>
        {!error?.field&&alert}
        <button className="primary" type="submit" disabled={busy}>{busy?'Подождите…':signup?'Создать аккаунт':'Войти'}<Icon name="arrow"/></button>
      </form>
    </>}
  </Modal>;
}

export function ConfirmAction({title,children,close,accept}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  async function submit(){
    if(busy)return;
    setBusy(true);
    try{await accept();close()}catch{setError(true);setBusy(false)}
  }
  return <Modal title={title} kind="confirmSheet" busy={busy} icon="trash" close={close}>
    <p>{children}</p>
    {error&&<p role="alert">Не удалось удалить. Проверьте соединение.</p>}
    <div className="dialogActions">
      <button className="ghost" disabled={busy} onClick={close}>Отмена</button>
      <button className="dangerAction" disabled={busy} onClick={submit}>{busy?'Удаляем…':'Удалить'}</button>
    </div>
  </Modal>;
}

export function Editor({title,subtitle,quote,fields,save,close,action='Сохранить'}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [discard,ask]=useState(false), form=useRef(null);
  const isNote=fields.some(([name])=>name==='body');
  const first=isNote?'body':fields[0][0];
  const icon=first==='label'?'bookmark':'note';
  function requestClose(){
    if(busy)return;
    if(discard){ask(false);return}
    const data=new FormData(form.current);
    if(fields.some(([key,,initial])=>data.get(key)!==String(initial??'')))ask(true);
    else close();
  }
  async function submit(e){
    e.preventDefault();
    if(busy||discard)return;
    const values=Object.fromEntries([...new FormData(e.currentTarget)].map(([k,v])=>[k,v.trim()]));
    if(!Object.values(values).some(Boolean)) return setError('Заполните хотя бы одно поле.');
    setBusy(true);
    try{await save(values);close()}catch(err){setError('Не удалось сохранить. Проверьте подключение и повторите попытку.')}finally{setBusy(false)}
  }
  return <Modal title={title} subtitle={subtitle} kind={'editSheet'+(isNote?' writing':'')} icon={icon} close={requestClose} busy={busy}>
    {quote&&<blockquote className="contextQuote" dir="auto">{quote}</blockquote>}
    <form className="stack" ref={form} onSubmit={submit} onInput={()=>{setError('');ask(false)}} onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();if(!busy&&!discard)e.currentTarget.requestSubmit()}}}>
      {fields.map(([name,label,value])=>isNote?
        name==='body'?<textarea key={name} data-initial aria-label={label} name={name} defaultValue={value||''} placeholder="Запишите мысль…" dir="auto" rows="5"/>:
        <input key={name} aria-label={label} name={name} defaultValue={value||''} dir="auto" maxLength="160" placeholder="Заголовок (необязательно)"/>:
        <label key={name}>{label}<input data-initial={name===first?true:undefined} name={name} defaultValue={value||''} maxLength="160"/></label>)}
      {error&&<p role="alert">{error}</p>}
      {discard?<div className="discardPrompt">
        <p role="status">Закрыть без сохранения?</p>
        <div className="dialogActions">
          <button type="button" className="ghost" onClick={()=>ask(false)}>Продолжить</button>
          <button type="button" className="dangerAction" onClick={close}>Не сохранять</button>
        </div>
      </div>:<div className="dialogActions">
        <button type="button" className="ghost" disabled={busy} onClick={requestClose}>Отмена</button>
        <button type="submit" disabled={busy}><Icon name="check" size={17}/>{busy?'Сохранение…':action}</button>
      </div>}
    </form>
  </Modal>;
}
export function Bookmark({book,page,passage,close}) {
  return <Editor title="Новая закладка" close={close} fields={[[ 'label','Название',page?'Страница '+page:passage.text.slice(0,65)],['group_name','Группа (необязательно)']]}
    save={v=>result(db.from('bookmarks').insert({...v,book_id:book.id,page:page||null,passage_id:passage?String(passage.id):null}))}/>;
}

export function ReaderHeader({book,children,more=false}) {
  return <header className="readerHead"><Link href="/" aria-label="Библиотека" className="ghost"><Icon name="back"/> <span>Библиотека</span></Link>
    <strong>{book?.title?.replace(/_/g,' ') || 'Чтение'}</strong>
    <div className="row">{children}{!more&&<Theme/>}</div></header>;
}
export function Failure({message='Не удалось загрузить данные.',retry}) {
  return <div className="empty" role="alert"><p>{message}</p><button className="outline" onClick={retry}>Повторить</button></div>;
}
export async function fetchRows(table,id,signal,uid,fields='*',range){
  try{return await readRows(table,id,signal,uid,fields,range)}
  catch(error){
    if(table!=='highlights'||!fields.split(',').includes('title')||!missingTitle(error))throw error;
    return readRows(table,id,signal,uid,fields.split(',').filter(k=>k!=='title').join(','),range);
  }
}
const readRows = (table,id,signal,uid,fields,range)=>rows(()=>{
  if(!uid||uid==='guest')throw Error('Требуется вход.');
  let query=db.from(table).select(fields,{count:'exact'}).eq('user_id',uid);
  if(id) query=query.eq('book_id',id);
  if(range) query=query.gte('page',range[0]).lte('page',range[1]);
  return query.order('id',{ascending:false});
}, signal);
