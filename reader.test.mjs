import {accountName,passwordIssue,authenticate,authMessage,credentials} from './app/account.mjs';
import {cleanQuote,containsPoint,lineRects,selectionRects} from './app/selection.mjs';
import {cacheBooks,lookupBook,publicShelf} from './app/catalog.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {groupBooks,seriesTitle,parse,matches,href,rows,pageNumber,indexBy} from './app/data.mjs';

import {nearestWord,readingOrder,touchRange} from './app/selection.mjs';
import {editionPath,openEdition} from './app/data.mjs';

test('the edition keeps a stable per-reader book id and does not reuse a scan',async()=>{
  const books=[{id:3,owner_id:null,pdf_path:'scan.pdf'},{id:4,owner_id:'b',pdf_path:editionPath}];
  const db={from(table){
    assert.equal(table,'books');
    let items=books.slice(),pending;
    return {
      select(){return this},eq(k,v){items=items.filter(b=>b[k]===v);return this},
      order(){return this},range(){return {data:items}},
      insert(row){pending={id:5,owner_id:'a',...row};return this},
      single(){books.push(pending);return {data:pending}}
    };
  }};
  assert.equal((await openEdition(db,'a')).id,5);
  assert.equal((await openEdition(db,'b')).id,4);
  assert.equal((await openEdition(db,'a')).id,5);
  assert.equal(books.length,3);
  assert.equal(books[0].pdf_path,'scan.pdf');
  assert.equal(href(books[2]),'/pdf/5');
});

import {highlightRow,writePageNote} from './app/data.mjs';
test('the mobile draft matches the database insert schema and the desktop one',()=>{
  const draft=touchRange(sampleWords(),12,15,100,100,5);
  const {handles,...desktop}=draft;
  assert.equal(handles.length,2);
  const row=highlightRow('1',{...draft,user_id:'ignored',extra:'ignored'},'#ffe14d');
  assert.deepEqual(row,{book_id:1,page:5,rects:draft.rects,text:'Раз два Раз два',color:'#ffe14d'});
  assert.deepEqual(row,highlightRow(1,desktop,'#ffe14d'));
});
test('notes retain title and body on current and legacy tables',async()=>{
  const v={title:'А',body:'Б'};
  assert.deepEqual(await writePageNote(data=>({data}),v),v);
  const calls=[];
  const old=await writePageNote(data=>{
    calls.push(data);
    return 'title' in data?{error:{code:'PGRST204',message:"Could not find the 'title' column of 'page_notes'"}}:{data};
  },v);
  assert.deepEqual(old,{body:'А\n\nБ'});
  assert.equal(calls.length,2);
});
test('never replay an ambiguous or unauthorized note write',async()=>{
  for(const error of [{code:'42501'},{code:'PGRST204',message:'body'},{message:'offline'}]){
    let count=0;
    await assert.rejects(writePageNote(()=>{count++;return {error}},{body:'Текст'}),e=>e===error);
    assert.equal(count,1);
  }
});

import {matchingMark,collapseMarks} from './app/data.mjs';
test('reselection finds the previous colour, including minor touch offsets',()=>{
  const a={id:1,page:9,book_id:3,text:'Мой текст',rects:[{x:.22,y:.21,w:.25,h:.02}]};
  const b={...a,id:2,text:'Мой\nтекст',color:'green',rects:[{x:.222,y:.211,w:.251,h:.02}]};
  const marks=collapseMarks([b,a,{...a,id:3,page:10},{...a,id:4,book_id:8},
    {...a,id:5,rects:[{x:.22,y:.3,w:.25,h:.02}]},
    {...a,id:6,text:'Мой',rects:[{x:.22,y:.21,w:.11,h:.02}]}]);
  assert.equal(marks.length,5);
  assert.deepEqual(marks[0].layerIds,[2,1]);
  assert.equal(matchingMark(marks,a).color,'green');
  assert.equal(matchingMark(marks,{...a,page:8}),undefined);
  assert.equal(a.layerIds,undefined);
});
test('one removal targets all legacy layers, undo creates one highlight',async()=>{
  const {db,conditions,changes}=quoteStore();
  const restore=await eraseQuote(db,'me',1,6,[6,2]);
  assert.ok(conditions.some(([k,v])=>k==='highlight_id'&&v.join(',')==='6,2'));
  assert.ok(conditions.some(([k,v])=>k==='id'&&v.join(',')==='6,2'));
  await restore();
  assert.equal(changes.filter(x=>x[1]==='insert').length,1);
});

import {eraseQuote} from './app/data.mjs';
function quoteStore({failDelete=false,failRestore=false}={}){
  const changes=[],conditions=[];
  let attempts=0;
  const db={from(table){
    let op,values;
    return {
      update(v){op='update';values=v;return this},
      delete(){op='delete';return this},
      insert(v){op='insert';values=v;return this},
      select(){return this},single(){return this},
      eq(k,v){conditions.push([k,v]);return this},
      in(k,v){conditions.push([k,v]);return this},
      is(k,v){conditions.push([k,v]);return this},
      then(done){
        changes.push([table,op,values]);
        if(op==='delete'&&failDelete)return done({error:Error('offline')});
        if(op==='update'&&values.highlight_id===42&&failRestore&&attempts++===0)return done({error:Error('offline')});
        done({data:op==='update'?[{id:7}]:op==='delete'?[{id:6,rects:[{x:0}],page:5,color:'#ffee44',title:'Тема',text:'Цитата'}]:{...values,id:42}});
      }
    };
  }};
  return {db,changes,conditions};
}
test('undo restores the original quote and only its still unlinked notes',async()=>{
  const {db,changes,conditions}=quoteStore();
  const undo=await eraseQuote(db,'me',1,6);
  assert.deepEqual(changes[0],['page_notes','update',{highlight_id:null}]);
  const restored=await undo();
  assert.equal(restored.title,'Тема');
  assert.equal(restored.user_id,'me');
  assert.deepEqual(restored.rects,[{x:0}]);
  assert.deepEqual(conditions.slice(-4),[['user_id','me'],['book_id',1],['id',[7]],['highlight_id',null]]);
  assert.equal(changes.at(-1)[2].highlight_id,42);
});
test('failed deletion reattaches the existing notes',async()=>{
  const {db,changes}=quoteStore({failDelete:true});
  await assert.rejects(eraseQuote(db,'me',1,6),/offline/);
  assert.deepEqual(changes.at(-1),['page_notes','update',{highlight_id:6}]);
});
test('a retry after failed relinking does not duplicate the quote',async()=>{
  const {db,changes}=quoteStore({failRestore:true});
  const undo=await eraseQuote(db,'me',1,6);
  await assert.rejects(undo(),/offline/);
  await undo();
  assert.equal(changes.filter(x=>x[1]==='insert').length,1);
});

function sampleWords(){
  const words=[];
  for(let i=0;i<6;i++)for(const [x,text,rtl] of [[5,'ب',true],[21,'أ',true],[41,'Раз',false],[65,'два',false]]){
    words.push({left:x,right:x+13,text,rtl,cy:8+i*12,h:10,top:3+i*12,bottom:13+i*12});
  }
  return readingOrder(words,100);
}
test('touch drag stays in the Russian column and can run backwards',()=>{
  const words=sampleWords();
  const a=nearestWord(words,42,8),b=nearestWord(words,70,20);
  const draft=touchRange(words,b,a,100,100,5);
  assert.equal(draft.text,'Раз два Раз два');
  assert.equal(draft.handles.length,2);
  assert.ok(draft.rects.every(r=>r.x>=.4));
  assert.equal(nearestWord(words,1,111,true),-1);
});
test('Arabic handles and words follow the right to left direction',()=>{
  const w=sampleWords(),d=touchRange(w,0,1,100,100,5);
  assert.equal(d.text,'أ ب');
  assert.ok(d.handles[0].x>d.handles[1].x);
});

test('correct the public two-volume credit without changing private books or favorites',()=>{
  const b={id:1,title:'Перевод Корана 1 часть',owner_id:null,series:'Коран (перевод Э. Кулиева)',author:'Абу Адель'};
  const g=groupBooks([b,{...b,id:2}])[0];
  assert.equal(g.parts.length,2);
  assert.equal(g.key,JSON.stringify([null,b.series]));
  assert.doesNotMatch(g.name,/Кулиев/);
  assert.equal(seriesTitle({...b,owner_id:'private'}),b.series);
  assert.equal(seriesTitle({...b,id:3}),b.series);
});
test('public snapshot contains only public display metadata',()=>{
  const publicBook={id:1,title:'public',owner_id:null,pdf_path:'file/private.pdf',extra:'private'};
  const rows=publicShelf([publicBook,{...publicBook,id:2,owner_id:'private-user'},{id:3,title:'unknown'}]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].pdf_path,true);
  assert.ok(!JSON.stringify(rows).includes('private'));
});
test('book cache cannot cross sessions or persist after logout',()=>{
  cacheBooks('a',[{id:2,title:'personal'}]);
  assert.equal(lookupBook('a','2').title,'personal');
  assert.equal(lookupBook('b',2),null);
  cacheBooks(null);
  assert.equal(lookupBook('a',2),null);
});
test('profile display name does not replace legacy login',()=>{
  const user={email:'reader@users.notes-site.app',user_metadata:{display_name:'Иван',nickname:'reader'}};
  assert.equal(accountName(user),'Иван');
  assert.equal(credentials('reader','oldpass',false).email,user.email);
});
test('password changes require current, distinct and confirmed credentials',()=>{
  assert.ok(passwordIssue('','long-new','long-new'));
  assert.ok(passwordIssue('old','new','new'));
  assert.ok(passwordIssue('long-new','long-new','long-new'));
  assert.ok(passwordIssue('old','long-new','different'));
  assert.equal(passwordIssue('old','long-new','long-new'),'');
});
test('email autofilled in either form is not interpreted as a nickname',()=>{
  for(const signup of [true,false]){
    assert.deepEqual(credentials('  Reader+tag@Mail.Ru ',' Long password ',signup),{email:'reader+tag@mail.ru',password:' Long password '});
  }
});
test('existing aliases keep the original mapping and shorter passwords',()=>{
  assert.deepEqual(credentials(' Read_23 ','abc',false),{email:'read_23@users.notes-site.app',password:'abc'});
  assert.equal(credentials('Read_23','longpassword',true).field,'login');
  assert.equal(credentials('read_23@users.notes-site.app','longpassword',true).field,'login');
  assert.equal(accountName({user_metadata:{nickname:'Read_23'}}),'Read_23');
  assert.equal(accountName({email:'private@mail.ru'}),'Профиль');
});
test('field validation reports the right input',()=>{
  for(const s of ['','bad@','a@@b.ru','a@b..ru','name@invalid','a b@z.ru'])assert.equal(credentials(s,'12345678',true).field,'login');
  assert.equal(credentials('reader@mail.ru','1234567',true).field,'password');
  assert.equal(credentials('reader@mail.ru','',false).field,'password');
});
test('auth routes to the correct provider call and handles either signup mode',async()=>{
  const input={email:'test@example.com',password:'not-a-real-password'};
  const url='https://library.example/';
  const session={user:{id:'reader'}};
  const auth={
    signInWithPassword(args){assert.deepEqual(args,input);return {data:{session}}},
    signUp(args){assert.deepEqual(args,{...input,options:{emailRedirectTo:url}});return {data:{user:session.user,session:null}}}
  };
  assert.equal(await authenticate(auth,input,false,url),'signed-in');
  assert.equal(await authenticate(auth,input,true,url),'confirm');
  assert.equal(await authenticate({signUp:()=>({data:{session}})},input,true,url),'signed-in');
  await assert.rejects(authenticate({signInWithPassword:()=>({error:Error('invalid')})},input,false,url),/invalid/);
});
test('provider errors are actionable without revealing server details',()=>{
  assert.match(authMessage({status:429}),/попыток/);
  assert.match(authMessage({code:'email_address_not_authorized'}),/отправку/);
  assert.match(authMessage({code:'email_not_confirmed'}),/подтвердите/);
  assert.doesNotMatch(authMessage({message:'secret detail'}),/secret/);
});
test('OCR fragments coalesce within one column, even with irregular baselines',()=>{
  const text=[{left:100,right:120,top:58,bottom:66},{left:132,right:202,top:58.3,bottom:66.5},
    {left:220,right:260,top:58,bottom:67},{left:120,right:172,top:71,bottom:80}];
  const r=selectionRects(text,{width:564,height:844,top:0,left:0});
  assert.equal(r.length,3);
  assert.equal(r[0].w,102/564);
  assert.ok(containsPoint(r,125/564,61/844));
  assert.ok(!containsPoint(r,211/564,61/844));
  assert.equal(lineRects(r,844/564).length,3);
});
test('existing highlights normalize without mutating stored rectangles',()=>{
  const input=[{x:.05,y:.3,w:.1,h:.01},{x:.16,y:.3,w:.1,h:.01}];
  assert.equal(lineRects(input).length,1);
  assert.equal(input[0].w,.1);
  assert.deepEqual(lineRects([null,{h:1}]),[]);
});
test('quote display joins accidental OCR line breaks and split words',()=>{
  assert.equal(cleanQuote('И\nсказал\nон:\n«По-\nсмотри\nсюда\n!»'),'И сказал он: «Посмотри сюда!»');
  assert.equal(cleanQuote('قلم\nكتاب'),'قلم كتاب');
  assert.equal(cleanQuote('что-то'), 'что-то');
});
test('PDF rectangles merge adjacent spans only, clip margins and drop duplicates',()=>{
  const page={width:200,height:100,left:5,top:10};
  const line={left:0,top:20,right:25,bottom:30};
  assert.deepEqual(selectionRects([line,line,{...line,left:26,right:45},{...line,left:55,right:65},{...line,top:100,bottom:150},{...line,right:0}],page),
    [{x:0,y:.1,w:.2,h:.1},{x:.25,y:.1,w:.05,h:.1},{x:0,y:.9,w:.1,h:.1}]);
});
test('series are sorted and personal titles never merge with shared titles',()=>{
  const result=groupBooks([{id:1,series:'A',part:2},{id:2,series:'A',part:1},{id:3,series:'A',owner_id:'private'}]);
  assert.equal(result.length,2);
  assert.deepEqual(result[0].parts.map(x=>x.id),[2,1]);
});
test('multi-word title and author search',()=>{
  assert.ok(matches('ученый книга','Книга_первая','Учёный'));
  assert.ok(!matches('том 2','том 3'));
});
test('preserves paragraphs and Arabic on import',()=>{
  assert.deepEqual(parse(' A\r\n# B\r\n\r\nمرحبا\n# C'),[{title:'Текст',passages:['A']},{title:'B',passages:['مرحبا']}]);
});
test('deep links use source location',()=>{
  assert.equal(href({id:3,pdf_path:'x'},{page:117}),'/pdf/3?page=117');
  assert.equal(href({id:1},{passage_id:'120'}),'/book/1#p-120');
  assert.equal(href({id:1},{section:4}),'/book/1?section=4');
});
test('clamp page navigation',()=>{
  assert.deepEqual([-1,0,'foo',8.9,112].map(x=>pageNumber(x,10)),[1,1,1,8,10]);
});
test('large catalogs and server row caps',async()=>{
  const a=Array.from({length:1189},(_,i)=>i);
  const items=await rows(()=>({range:(from,to)=>({data:a.slice(from,Math.min(to+1,from+200)),count:a.length})}));
  assert.deepEqual(items,a);
});
test('surface database errors',async()=>{
  await assert.rejects(rows(()=>({range:()=>({error:Error('denied')})})),/denied/);
});
test('index multiple notes per page',()=>{
  assert.equal(indexBy([{page:3},{page:3},{page:6}],'page').get(3).length,2);
});
