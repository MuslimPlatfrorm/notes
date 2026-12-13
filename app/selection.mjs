// A range can report both a whole span and its text, plus zero-width line breaks.
export function selectionRects(rects, page) {
  if(!(page.width>0 && page.height>0))return [];
  const lines=[];
  for(const r of Array.from(rects).sort((a,b)=>a.top-b.top||a.left-b.left)){
    const left=Math.max(0,r.left-page.left), right=Math.min(page.width,r.right-page.left);
    const top=Math.max(0,r.top-page.top), bottom=Math.min(page.height,r.bottom-page.top);
    const h=bottom-top;
    if(right-left<=.5 || h<=1)continue;
    const prev=lines.at(-1);
    if(prev && Math.abs(prev.top-top)<h*.22 && Math.abs(prev.bottom-bottom)<h*.22 &&
       left<=prev.right+h*.26 && right>=prev.left-h*.26){
      prev.left=Math.min(left,prev.left);prev.right=Math.max(right,prev.right);
      prev.top=Math.min(top,prev.top);prev.bottom=Math.max(bottom,prev.bottom);
    }else if(lines.length<500)lines.push({left,right,top,bottom});
  }
  return lines.map(({left,right,top,bottom})=>({
    x:left/page.width,y:top/page.height,w:(right-left)/page.width,h:(bottom-top)/page.height
  }));
}
