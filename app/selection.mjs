export function cleanQuote(text='') {
  return String(text??'').replace(/\u00ad/g,'')
    .replace(/(\p{L})[-‐]\s*\n\s*(?=\p{Ll})/gu,'$1')
    .replace(/\s+/g,' ').replace(/\s+([,.;:!?»])/g,'$1').replace(/([«(])\s+/g,'$1').trim();
}

// Match words to baselines before merging. OCR often produces one box per word.
// A page-relative limit keeps the gutter between newspaper-style columns clear.
function mergeLines(fragments,width){
  const bands=[];
  for(const rect of fragments.sort((a,b)=>a.top-b.top||a.left-b.left)){
    const h=rect.bottom-rect.top, center=rect.top+h/2;
    let band=bands.at(-1);
    if(!band||Math.abs(center-band.center)>Math.max(h,band.height)*.43){
      band={center,height:h,words:[]};bands.push(band);
    }
    band.words.push(rect);
  }
  const lines=[];
  for(const band of bands){
    let prev=null;
    for(const word of band.words.sort((a,b)=>a.left-b.left)){
      const gap=Math.min(width*.026,band.height*1.82);
      if(prev&&word.left-prev.right<=gap){
        prev.left=Math.min(prev.left,word.left);prev.right=Math.max(prev.right,word.right);
        prev.top=Math.min(prev.top,word.top);prev.bottom=Math.max(prev.bottom,word.bottom);
      }else{
        prev={...word};lines.push(prev);
      }
    }
  }
  return lines;
}
export function lineRects(rects=[],ratio=1.5){
  const words=[];
  if(!Array.isArray(rects))return [];
  for(const r of rects){
    if(!r||![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.w<=0||r.h<=0)continue;
    words.push({left:r.x,right:r.x+r.w,top:r.y*ratio,bottom:(r.y+r.h)*ratio});
  }
  return mergeLines(words,1).map(l=>({x:l.left,y:l.top/ratio,w:l.right-l.left,h:(l.bottom-l.top)/ratio}));
}
export function containsPoint(rects,x,y){
  return rects.some(r=>x>=r.x-.003&&x<=r.x+r.w+.003&&y>=r.y-.002&&y<=r.y+r.h+.002);
}

// A range can report both a whole span and its text, plus zero-width line breaks.
export function selectionRects(rects, page) {
  if(!(page.width>0 && page.height>0))return [];
  const words=[];
  for(const r of Array.from(rects)){
    const left=Math.max(0,r.left-page.left), right=Math.min(page.width,r.right-page.left);
    const top=Math.max(0,r.top-page.top), bottom=Math.min(page.height,r.bottom-page.top);
    const h=bottom-top;
    if(right-left<=.5 || h<=1)continue;
    words.push({left,right,top,bottom});
  }
  const lines=mergeLines(words,page.width).slice(0,500);
  return lines.map(({left,right,top,bottom})=>({
    x:left/page.width,y:top/page.height,w:(right-left)/page.width,h:(bottom-top)/page.height
  }));
}
