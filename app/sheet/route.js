import { PDFDocument, ParseSpeeds } from 'pdf-lib';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=30;

const limit=68*1024*1024;
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const denied=(status=403)=>new Response(null,{status,headers});
let hot=null;
async function parseFile(response){
  if(response.status!==200||!response.body||Number(response.headers.get('content-length'))>limit)throw Error('size');
  let length=0;
  const pieces=[];
  const reader=response.body.getReader();
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    length+=value.byteLength;
    if(length>limit){await reader.cancel();throw Error('size')}
    pieces.push(value);
  }
  const bytes=new Uint8Array(length);
  let offset=0;
  for(const piece of pieces){bytes.set(piece,offset);offset+=piece.length}
  return PDFDocument.load(bytes,{updateMetadata:false,parseSpeed:ParseSpeeds.Fastest});
}

// Only the nine original shared volumes are eligible. Resolve the storage path
// from the live database, never from request data. Recheck storage access on hits.
export async function POST(request){
  const authorization=request.headers.get('authorization')||'';
  if(!/^Bearer [A-Za-z0-9._-]{30,8192}$/.test(authorization))return denied();
  const url=new URL(request.url);
  const id=Number(url.searchParams.get('id')),page=Number(url.searchParams.get('page'));
  if(!Number.isInteger(id)||id<1||id>9||!Number.isInteger(page)||page<1||page>50000)return denied(400);
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const apikey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!base||!apikey||authorization==='Bearer '+apikey)return denied();
  const init={cache:'no-store',redirect:'error',headers:{apikey,authorization},signal:AbortSignal.timeout(20000)};
  try{
    const meta=await fetch(new URL('/rest/v1/books?select=pdf_path&owner_id=is.null&id=eq.'+id,base),init);
    if(!meta.ok)return denied();
    const [book]=await meta.json();
    const parts=book?.pdf_path?.split('/');
    if(!parts?.length||parts.some(s=>!s||s==='.'||s==='..'))return denied();
    const path=parts.map(encodeURIComponent).join('/');
    const file=new URL('/storage/v1/object/authenticated/pdfs/'+path,base);
    const cached=hot?.key===path&&hot.until>Date.now()?hot:null;
    const res=await fetch(file,cached?{...init,headers:{...init.headers,Range:'bytes=0-0'}}:init);
    if(!res.ok)return denied();
    const etag=res.headers.get('etag');
    let slot;
    if(cached&&etag&&etag===cached.etag){
      res.body?.cancel().catch(()=>{});
      slot=cached;
    }else{
      let whole=res;
      if(res.status===206){res.body?.cancel().catch(()=>{});whole=await fetch(file,init)}
      slot={key:path,etag:whole.headers.get('etag'),until:Date.now()+240000,pdf:parseFile(whole)};
      hot=slot;
      slot.pdf.catch(()=>{if(hot===slot)hot=null});
    }
    const source=await slot.pdf;
    const total=source.getPageCount();
    if(!total||page>total)return denied(416);
    const doc=await PDFDocument.create({updateMetadata:false});
    const [leaf]=await doc.copyPages(source,[page-1]);
    doc.addPage(leaf);
    const bytes=await doc.save({addDefaultPage:false,updateFieldAppearances:false});
    if(bytes.length>3900000)return denied(413);
    return new Response(bytes,{headers:{...headers,'Content-Type':'application/octet-stream',
      'X-Page-Count':String(total),'X-Sheet-Size':String(bytes.length)}});
  }catch{return denied(503)}
}
