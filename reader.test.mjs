import test from 'node:test';
import assert from 'node:assert/strict';
import {groupBooks,parse,matches,href,rows,pageNumber,indexBy} from './app/data.mjs';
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
