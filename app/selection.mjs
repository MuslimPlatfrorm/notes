// Touch ranges stay out of window.getSelection(), so the OS does not open a
// second floating toolbar. Measure only on long press, never during scrolling.
export function readingOrder(words,width){
  const rows=[];
  for(const w of words.sort((a,b)=>a.cy-b.cy)){
    let row=rows.at(-1);
    if(!row||w.cy-row.cy>Math.max(row.h,w.h)*.45){
      row={cy:w.cy,h:w.h,parts:[]};rows.push(row);
    }
    row.parts.push(w);
  }
  // Prefer a persistent whitespace gutter, even for asymmetric translations.
  let split=0,best=0;
  if(rows.length>=5)for(let k=30;k<=70;k++){
    const x=width*k/100;
    let score=0,paired=0;
    for(const {parts} of rows){
      let left=0,right=width;
      for(const w of parts){
        if(w.right<=x)left=Math.max(left,w.right);
        else if(w.left>=x)right=Math.min(right,w.left);
        else{left=right=x;break}
      }
      if(left===right)score-=2;
      else if(left&&right<width&&Math.min(x-left,right-x)>width*.009){score++;paired++}
    }
    if(paired>=3&&score>best){best=score;split=x}
  }
  const lists=[[],[]];
  for(const row of rows){
    for(let i=0;i<2;i++){
      const group=row.parts.filter(w=>Number(!!split&&w.left>=split)===i);
      if(!group.length)continue;
      const rtl=group.filter(w=>w.rtl).length>group.length/2;
      group.sort((a,b)=>rtl?b.left-a.left:a.left-b.left);
      group.forEach(w=>{w.line=row.cy;w.rtl=rtl});
      lists[i].push(...group);
    }
  }
  return lists.flat();
}
function measureWords(layer){
  const page=layer.getBoundingClientRect(),words=[],range=document.createRange();
  for(const span of layer.querySelectorAll('span')){
    const node=span.firstChild;
    if(node?.nodeType!==3)continue;
    for(const match of node.data.matchAll(/\S+/gu)){
      const text=match[0];
      range.setStart(node,match.index);range.setEnd(node,match.index+text.length);
      const b=range.getBoundingClientRect();
      if(b.width<.4||b.height<=1)continue;
      const top=b.top-page.top;
      words.push({text,left:b.left-page.left,right:b.right-page.left,top,
        bottom:top+b.height,h:b.height,cy:top+b.height/2,rtl:/[\u0590-\u08ff]/u.test(text)});
    }
  }
  return readingOrder(words,page.width);
}
export function nearestWord(words,x,y,initial=false){
  let dist=initial?18:Infinity,index=-1;
  words.forEach((w,i)=>{
    const d=Math.hypot(Math.max(0,w.left-x,x-w.right),1.45*(w.cy-y));
    if(d<dist){dist=d;index=i}
  });
  return index;
}
export function touchRange(words,a,b,width,height,page){
  const selected=words.slice(Math.min(a,b),Math.max(a,b)+1);
  const text=cleanQuote(selected.map((w,i)=>(!i?'':selected[i-1].line===w.line?' ':'\n')+w.text).join(''));
  const rects=selectionRects(selected,{left:0,top:0,width,height});
  const handles=[selected[0],selected.at(-1)].map((w,i)=>({
    x:(w.rtl!==!!i?w.right:w.left)/width,y:(i?w.bottom:w.top)/height
  }));
  return {page,rects,text:text.slice(0,1500),handles};
}
export function bindTouch(box,state,show,clear,drag,rememberPointer){
  let timer,origin,frame,active=false,offset;
  function cancel(){
    clearTimeout(timer);cancelAnimationFrame(frame);origin=null;
    if(active)drag(false);
    active=false;
  }
  function update(p){
    const s=state.current;
    if(!s||!s.layer.isConnected)return;
    const r=s.layer.getBoundingClientRect();
    const i=nearestWord(s.words,p.clientX-r.left-offset.x,p.clientY-r.top-offset.y);
    if(i<0||i===s.end)return;
    s.end=i;
    show(touchRange(s.words,s.start,i,r.width,r.height,s.page));
  }
  function down(e){
    cancel();
    if(e.touches.length!==1)return;
    const p=e.touches[0],handle=e.target.closest('[data-handle]');
    const s=state.current;
    if(handle&&s){
      e.preventDefault();
      const first=handle.dataset.handle==='0';
      const [a,b]=[Math.min(s.start,s.end),Math.max(s.start,s.end)];
      s.start=first?b:a;s.end=first?a:b;
      const w=s.words[s.end],r=s.layer.getBoundingClientRect();
      offset={x:p.clientX-r.left-(w.rtl===first?w.right:w.left),y:p.clientY-r.top-w.cy};
      origin=p;active=true;drag(true);rememberPointer.current=null;return;
    }
    if(s){clear();rememberPointer.current=null;return}
    const layer=e.target.closest('.textLayer');
    if(!layer)return;
    box.dataset.touch='true';
    origin=p;offset={x:0,y:0};
    timer=setTimeout(()=>{
      if(!layer.isConnected)return;
      const words=measureWords(layer),r=layer.getBoundingClientRect();
      const start=nearestWord(words,p.clientX-r.left,p.clientY-r.top,true);
      if(start<0)return;
      clear();
      const page=Number(layer.closest('[data-page]').dataset.page);
      state.current={layer,words,start,end:start,page};
      active=true;drag(true);rememberPointer.current=null;
      show(touchRange(words,start,start,r.width,r.height,page));
    },360);
  }
  function move(e){
    if(!origin||e.touches.length!==1)return cancel();
    const p=e.touches[0];
    if(!active){
      if(Math.hypot(p.clientX-origin.clientX,p.clientY-origin.clientY)>8)cancel();
      return;
    }
    if(e.cancelable)e.preventDefault();
    cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>update(p));
  }
  function end(e){
    if(active){
      if(e.cancelable)e.preventDefault();
      if(e.type==='touchend'&&e.changedTouches.length)update(e.changedTouches[0]);
    }
    cancel();
  }
  function context(e){if(box.dataset.touch&&e.target.closest('.page'))e.preventDefault()}
  const events={touchstart:down,touchmove:move,touchend:end,touchcancel:end,contextmenu:context};
  for(const [name,fn] of Object.entries(events))box.addEventListener(name,fn,{passive:false});
  return ()=>{
    cancel();
    for(const [name,fn] of Object.entries(events))box.removeEventListener(name,fn);
  };
}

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
