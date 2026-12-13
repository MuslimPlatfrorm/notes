// One signed, in-memory PDF per tab. No bytes, URLs or reading data in persistent caches.
import {supabase as db} from '../lib/supabase.js';
import {result,pageNumber,read} from './data.mjs';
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

async function open(entry,book){
  const libPromise=engine();
  const bucket=db.storage.from('pdfs');
  const signing=bucket.createSignedUrl(book.pdf_path,3600);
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
  if(matches(uid,book)||active?.notify)return;
  const entry=create(uid,book,explicit);
  expire(entry);
  entry.ready.then(({pdf})=>{
    if(entry.used||entry.closed)return;
    const last=read('progress.'+uid,[]).find(x=>x.id===book.id);
    return pdf.getPage(pageNumber(last?.page,pdf.numPages));
  }).catch(()=>{});
}

export async function connectPdf(uid,id,signal,showBook,notify,onFailure){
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
  return entry.ready;
}
