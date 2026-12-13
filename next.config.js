/** @type {import('next').NextConfig} */
const origin = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : '';
const csp = [
  "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'",
  "form-action 'self'", "worker-src 'self' blob:", "font-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'", "script-src 'self' 'unsafe-inline'",
  "connect-src 'self' blob: data: " + origin, "img-src 'self' data: blob: " + origin
].join('; ');
const config = {
  // A small VPS can build with a single worker and run the standalone bundle.
  ...(process.env.NOTES_STANDALONE==='1'?{output:'standalone',experimental:{cpus:1}}:{}),
  async rewrites(){
    return {fallback:[{source:'/editions/'+edition,destination:upstream}]};
  },
  poweredByHeader: false,
  async headers() {
    const headers = [
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'X-Frame-Options',value:'DENY'},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=(), payment=()'}
    ];
    // Next 14 static pages include inline hydration scripts. Dev HMR needs eval.
    if(process.env.NODE_ENV==='production')headers.push({key:'Content-Security-Policy',value:csp});
    return [{source:'/:path*',headers}];
  },
  webpack(config) {
    config.resolve.alias.canvas = false;
    return config;
  }
};

// Fetch the public edition once per production build. Never forward a
// reader's credentials or accept an arbitrary remote address.
const edition='rst-dc-verses-notes-a5.pdf';
const upstream='https://dl.only.bible/ebooks/rst-dc/'+edition;
async function prepareEdition(){
  const fs=require('node:fs/promises');
  const dir=require('node:path').join(__dirname,'public','editions');
  const response=await fetch(upstream,{redirect:'error',signal:AbortSignal.timeout(25000)});
  if(!response.ok||!response.body)throw Error('download');
  const parts=[];
  let size=0;
  for await(const part of response.body){
    size+=part.length;
    if(size>12*1024*1024)throw Error('size');
    parts.push(part);
  }
  const bytes=Buffer.concat(parts);
  if(size<5000000||bytes.toString('ascii',0,5)!=='%PDF-'||
     !bytes.subarray(-2048).includes('%%EOF'))throw Error('invalid PDF');
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(dir+'/'+edition,bytes);
}
module.exports=async phase=>{
  if(phase==='phase-production-build'){
    try{await prepareEdition()}catch{console.warn('Only Bible unavailable at build time. Using fixed upstream fallback.')}
  }
  return config;
};
