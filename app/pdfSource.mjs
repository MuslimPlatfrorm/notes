// One signed, in-memory PDF per tab. No bytes, URLs or reading data in persistent caches.
import {supabase as db} from '../lib/supabase.js';
import {editionPath,result,pageNumber,read} from './data.mjs';
import {lookupBook} from './catalog.mjs';

const CHUNK=131072;
let active=null;
const savingData=()=>navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType||'');
const engine=()=>import('pdfjs-dist/build/pdf').then(lib=>{
  lib.GlobalWorkerOptions.workerSrc='/pdf.worker.min.js';
  return lib;
});
export function prepareEngine(){
  if(!savingData())engine().catch(()=>{});
}
function dispose(entry){
  if(!entry||entry.closed)return;
  entry.closed=true;
  clearTimeout(entry.timer);
  entry.controller.abort();
  entry.cleanup?.();
  entry.task?.destroy()?.catch(()=>{});
  if(active===entry)active=null;
}
export function clearPdf(){dispose(active)}
function expire(entry){
  clearTimeout(entry.timer);
  entry.timer=setTimeout(()=>dispose(entry),90000);
}
function report(entry,label){
  entry.status=label;
  entry.notify?.(label);
}
const size=n=>n<1048576?Math.round(n/1024)+' КБ':(n/1048576).toFixed(1)+' МБ';
async function readWhole(response,entry){
  if(!response.ok||response.status===206)throw Error('file');
  const total=Number(response.headers.get('content-length'));
  if(!response.body)return new Uint8Array(await response.arrayBuffer());
  const stream=response.body.getReader(), chunks=[];
  let loaded=0,last=0;
  while(true){
    const {value,done}=await stream.read();
    if(done)break;
    loaded+=value.length;
    chunks.push(value);
    if(Date.now()-last>250){
      last=Date.now();report(entry,'Загружено '+size(loaded)+(total?' из '+size(total):''));
    }
  }
  const bytes=new Uint8Array(loaded);
  let p=0;
  for(const chunk of chunks){bytes.set(chunk,p);p+=chunk.length}
  return bytes;
}

async function source(url,entry){
  const init={signal:entry.controller.signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'};
  // This typeset file needs data scattered throughout the PDF to lay out
  // page one. Avoid dozens of serial round trips and reuse only public bytes.
  if(entry.path===editionPath&&url==='/'+editionPath){
    const res=await fetch(url+'?v=1',{...init,cache:'force-cache'});
    return {data:await readWhole(res,entry)};
  }
  const get=(begin,end)=>fetch(url,{...init,headers:{Range:'bytes='+begin+'-'+(end-1)}});
  // Some storage CDNs hide Content-Range and Accept-Ranges from JavaScript.
  // An actual 206 response plus the HEAD length still permits random access.
  const length=fetch(url,{...init,method:'HEAD'}).then(r=>r.ok?Number(r.headers.get('content-length')):0).catch(()=>0);
  const first=await get(0,CHUNK);
  if(first.status===200){
    if(!entry.used){await first.body?.cancel();throw Error('skip speculative full download')}
    return {data:await readWhole(first,entry)};
  }
  if(first.status!==206)throw Error('range');
  const initial=new Uint8Array(await first.arrayBuffer());
  const total=Number(first.headers.get('content-range')?.split('/')[1]) || await length;
  if(total===initial.length || (!total&&initial.length<CHUNK))return {data:initial};
  if(!Number.isSafeInteger(total)||total<CHUNK||initial.length!==CHUNK)throw Error('length');
  let received=initial.length;
  const block=async(begin,end)=>{
    const res=await get(begin,end);
    if(res.status!==206){await res.body?.cancel();throw Error('partial')}
    const range=res.headers.get('content-range');
    if(range && !range.startsWith('bytes '+begin+'-'+(end-1)+'/'))throw Error('offset');
    const data=new Uint8Array(await res.arrayBuffer());
    if(data.length!==end-begin)throw Error('size');
    received+=data.length;
    report(entry,'Читаем фрагменты · '+size(received)+' из '+size(total));
    return data;
  };
  const last=Math.floor((total-1)/CHUNK)*CHUNK;
  const tail=block(last,total).catch(()=>null);
  return {total,initial,async request(begin,end){
    if(begin===last&&end===total){const bytes=await tail;if(bytes)return bytes}
    return block(begin,end);
  }};
}

// A single small sheet from the public catalog may be kept for ten minutes in
// this tab. The key is scoped to the current account and original storage object.
const savedKey='reader.lastSharedSheet';
const imageKey='reader.lastSharedPreview';
// Only a rendered canvas from the nine shared books. Notes and highlights
// are separate DOM layers and never enter the preview.
export function previewFor(uid,id){
  if(!/^[1-9]$/.test(id))return null;
  try{
    const c=JSON.parse(sessionStorage.getItem(imageKey));
    if(!c||c.expires<Date.now()||c.uid!==uid||c.id!==id)return null;
    const last=read('progress.'+uid,[]).find(x=>String(x.id)===id);
    const n=pageNumber(new URLSearchParams(location.search).get('page')||last?.page,50000);
    if(c.page!==n||!c.url?.startsWith('data:image/webp;base64,'))return null;
    return c;
  }catch{return null}
}
function savePreview(entry,page,canvas){
  if(!canvas?.width||!canvas.classList.contains('pageReady')||entry.closed||active!==entry)return;
  const stamp=entry.preview={};
  canvas.toBlob?.(blob=>{
    if(!blob||blob.type!=='image/webp'||blob.size>480000)return;
    const reader=new FileReader();
    reader.onload=()=>{
      if(entry.closed||active!==entry||entry.preview!==stamp)return;
      try{
        sessionStorage.setItem(imageKey,JSON.stringify({uid:entry.uid,id:entry.id,page,
          url:reader.result,expires:Date.now()+600000}));
      }catch{}
    };
    reader.readAsDataURL(blob);
  },'image/webp',.86);
}
export function forgetSheet(){try{sessionStorage.removeItem(imageKey);sessionStorage.removeItem(savedKey)}catch{}}
function cachedSheet(entry,n){
  try{
    const c=JSON.parse(sessionStorage.getItem(savedKey));
    if(!c||c.expires<Date.now()||c.uid!==entry.uid){forgetSheet();return}
    if(c.id!==entry.id||c.path!==entry.path||c.page!==n||!Number.isInteger(c.count)||c.count<n)return;
    return {count:c.count,bytes:Uint8Array.from(atob(c.data),x=>x.charCodeAt(0))};
  }catch{forgetSheet()}
}
function saveSheet(entry,n,count,bytes){
  if(bytes.length>950000||entry.closed||active!==entry)return;
  try{
    let raw='';
    for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
    sessionStorage.setItem(savedKey,JSON.stringify({uid:entry.uid,id:entry.id,path:entry.path,
      page:n,count,expires:Date.now()+600000,data:btoa(raw)}));
  }catch{}
}
async function requestSheet(entry,n,first=false){
  try{return await singleSheet(entry,n)}
  catch(error){
    if(entry.closed||(!entry.used&&first)||!(error.name==='AbortError'||error instanceof TypeError||error.temporary))throw error;
    if(first)report(entry,'Повторно запрашиваем страницу '+n+'…');
    return singleSheet(entry,n);
  }
}
async function singleSheet(entry,n){
  const token=(await db.auth.getSession()).data?.session;
  if(!token?.access_token||token.user.id!==entry.uid)throw Error('session');
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  const timer=setTimeout(cancel,16000);
  const signal=entry.controller.signal;
  if(signal.aborted)cancel();
  signal.addEventListener('abort',cancel,{once:true});
  try{
    const res=await fetch('/sheet?id='+entry.id+'&page='+n,{method:'POST',
      headers:{Authorization:'Bearer '+token.access_token},cache:'no-store',redirect:'error',signal:controller.signal});
    if(res.status>=500)throw Object.assign(Error('upstream'),{temporary:true});
    const count=Number(res.headers.get('x-page-count'));
    if(!res.ok||!Number.isInteger(count)||count<n||count>50000)throw Error('page');
    const bytes=new Uint8Array(await res.arrayBuffer());
    if(!bytes.length)throw Error('empty');
    return {count,bytes};
  }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
}

async function paged(entry,book){
  const last=read('progress.'+entry.uid,[]).find(x=>String(x.id)===entry.id);
  const page=pageNumber((location.pathname==='/pdf/'+entry.id&&new URLSearchParams(location.search).get('page'))||last?.page,50000);
  const memory=cachedSheet(entry,page);
  report(entry,memory?'Восстанавливаем страницу…':'Открываем страницу '+page+'…');
  // Start the worker while the server is still extracting the requested leaf.
  const workerReady=engine().then(lib=>{
    if(entry.closed||entry.skipSheets)throw Error('closed');
    const worker=lib.PDFWorker?new lib.PDFWorker():undefined;
    entry.cleanup=()=>worker?.destroy();
    return {lib,worker};
  });
  const [{lib,worker},first]=await Promise.all([workerReady,memory||requestSheet(entry,page,true)]);
  if(entry.closed)throw Error('closed');
  const pages=new Map();
  entry.cleanup=()=>{
    for(const slot of pages.values())slot.task?.destroy()?.catch(()=>{});
    pages.clear();worker?.destroy();
  };
  const pdf={numPages:first.count,
    info(n){
      const sizeKb=Math.round((pages.get(n)?.bytes?.length||0)/1024);
      return 'Страница '+n+' · '+sizeKb+' КБ'+(memory&&n===page?' · из памяти вкладки':'');
    },
    async getPage(n){
      if(entry.closed)throw Error('closed');
      const old=pages.get(n);
      if(old){pages.delete(n);pages.set(n,old);return old.ready}
      const slot={};
      pages.set(n,slot);
      slot.ready=(async()=>{
        const data=n===page?first:await requestSheet(entry,n);
        if(entry.closed||pages.get(n)!==slot)throw Error('closed');
        slot.bytes=data.bytes;
        slot.task=lib.getDocument({data:data.bytes.slice(),isEvalSupported:false,worker});
        const document=await slot.task.promise;
        const leaf=await document.getPage(1);
        slot.loaded=true;
        return leaf;
      })().catch(err=>{
        if(pages.get(n)===slot)pages.delete(n);
        slot.task?.destroy()?.catch(()=>{});
        throw err;
      });
      if(pages.size>10){
        const [key,evicted]=pages.entries().next().value;
        pages.delete(key);evicted.task?.destroy()?.catch(()=>{});
      }
      return slot.ready;
    },
    remember(n,canvas){
      const slot=pages.get(n);
      if(slot?.loaded){saveSheet(entry,n,first.count,slot.bytes);savePreview(entry,n,canvas)}
    }
  };
  await pdf.getPage(page);
  return {lib,pdf};
}
async function open(entry,book){
  if(book.owner_id===null&&/^[1-9]$/.test(entry.id)){
    try{return await paged(entry,book)}
    catch(err){
      entry.skipSheets=true;entry.cleanup?.();entry.cleanup=null;
      if(entry.closed)throw err;
      forgetSheet();
      if(!entry.used)throw err;
      report(entry,'Открываем оригинал…');
    }
  }
  return original(entry,book);
}
async function original(entry,book){
  const libPromise=engine();
  const bucket=db.storage.from('pdfs');
  const signing=book.pdf_path===editionPath?{data:{signedUrl:'/'+editionPath}}:
    bucket.createSignedUrl(book.pdf_path,3600);
  const [lib,signed]=await Promise.all([libPromise,signing]);
  const signal=entry.controller.signal;
  if(signal.aborted)throw Error('closed');
  const url=signed.data?.signedUrl;
  report(entry,'Открываем страницу…');
  const start=async options=>{
    if(signal.aborted)throw Error('closed');
    entry.task=lib.getDocument({...options,isEvalSupported:false,disableAutoFetch:true,disableStream:true,rangeChunkSize:CHUNK});
    const pdf=await entry.task.promise;
    if(signal.aborted)throw Error('closed');
    return {lib,pdf};
  };
  if(!url){
    if(!entry.used)throw Error('no signed URL');
    const file=await result(bucket.download(book.pdf_path));
    return start({data:await file.arrayBuffer()});
  }
  let src;
  try{src=await source(url,entry)}catch(err){
    if(signal.aborted||!entry.used)throw err;
    return start({url});
  }
  if(src.data)return start({data:src.data});
  let rejectRange;
  const failed=new Promise((_,reject)=>{rejectRange=reject});
  const transport=new lib.PDFDataRangeTransport(src.total,src.initial,true);
  transport.requestDataRange=(begin,end)=>{
    src.request(begin,end).then(bytes=>{
      if(!signal.aborted)transport.onDataRange(begin,bytes);
    }).catch(err=>{
      if(signal.aborted)return;
      entry.error=err;
      rejectRange(err);
      entry.onFailure?.();
      dispose(entry);
    });
  };
  return Promise.race([start({range:transport}),failed]);
}

function create(uid,book,used){
  dispose(active);
  const entry={uid,id:String(book.id),path:book.pdf_path,used,created:Date.now(),controller:new AbortController(),status:'Получаем доступ к книге…'};
  active=entry;
  entry.ready=open(entry,book).catch(err=>{dispose(entry);throw err});
  return entry;
}
function matches(uid,book){
  return active&&!active.closed&&active.uid===uid&&active.id===String(book.id)&&active.path===book.pdf_path&&Date.now()-active.created<3300000;
}
export function warmBook(uid,book,explicit=false){
  if(!uid||uid==='guest'||typeof book?.pdf_path!=='string'||(!explicit&&savingData()))return;
  if(book.pdf_path===editionPath&&!explicit){prepareEngine();return}
  if(matches(uid,book)||active?.notify){
    if(explicit&&matches(uid,book))active.started=performance.now();
    return;
  }
  const entry=create(uid,book,explicit);
  if(explicit)entry.started=performance.now();
  expire(entry);
  entry.ready.then(({pdf})=>{
    if(entry.used||entry.closed)return;
    const last=read('progress.'+uid,[]).find(x=>x.id===book.id);
    return pdf.getPage(pageNumber(last?.page,pdf.numPages));
  }).catch(()=>{});
}

export async function connectPdf(uid,id,signal,showBook,notify,onFailure){
  engine().catch(()=>{});
  const book=lookupBook(uid,id)||await result(db.from('books').select('*').eq('id',id).abortSignal(signal).single());
  if(signal.aborted||!book?.pdf_path)throw Error('book');
  showBook(book);
  const entry=matches(uid,book)?active:create(uid,book,true);
  clearTimeout(entry.timer);
  entry.used=true;
  entry.notify=notify;
  entry.onFailure=onFailure;
  notify(entry.status);
  signal.addEventListener('abort',()=>{
    if(entry.notify!==notify)return;
    entry.notify=entry.onFailure=null;
    if(!entry.closed)expire(entry);
  },{once:true});
  const doc=await entry.ready;
  const started=entry.started;entry.started=null;
  return {...doc,started};
}
