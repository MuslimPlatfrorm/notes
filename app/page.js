import Home from './Library';
import {publicShelf} from './catalog.mjs';

export const revalidate = 60;

// A bounded, anonymous snapshot for first paint. No user cookies or session on the server.
async function snapshot() {
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!base || !key)return [];
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),3500);
  try{
    const url=new URL('/rest/v1/books',base);
    url.search=new URLSearchParams({
      select:'id,title,author,owner_id,part,series,pdf_path,cover_path',
      owner_id:'is.null',order:'title.asc,id.asc',limit:'120'
    }).toString();
    const headers={apikey:key};
    if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
    const response=await fetch(url,{headers,signal:controller.signal,next:{revalidate:60}});
    if(response.ok)return publicShelf(await response.json());
  }catch{
    // Builds and anonymous requests can run without a reachable Supabase project.
  }finally{clearTimeout(timeout)}
  return [];
}

export default async function Page(){
  return <Home initial={await snapshot()}/>;
}
