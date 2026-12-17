// A slow SELECT may finish after a local edit. Reapply just the changes that
// overlapped that SELECT, including writes already in flight at its start.
export function journal(){
  const reads=new Set(), pending=new Set();
  return {
    begin(){
      const actions=[...pending];
      reads.add(actions);
      return {
        finish(data){reads.delete(actions);return actions.reduce((rows,action)=>action(rows),data)},
        cancel(){reads.delete(actions)}
      };
    },
    change(fn,temporary=false){
      if(temporary)pending.add(fn);
      for(const list of reads)list.push(fn);
      return ()=>pending.delete(fn);
    }
  };
}
export const put=(list,row,removeId=row.id)=>[row,...list.filter(x=>x.id!==removeId&&x.id!==row.id)];
export function selectRecords(records,{q,all,cur,filter,newest},matches){
  const visible=records.filter(n=>(all||n.page===cur)&&
    (filter==='all'||filter===n.table)&&matches(q,n.text,n.title,n.body,String(n.page)));
  const parents=new Map(visible.filter(n=>n.table==='highlights').map(n=>[n.id,[]]));
  const separate=visible.filter(n=>{
    const group=n.table==='page_notes'&&parents.get(n.parent);
    if(!group)return true;
    group.push({...n,attached:true});
    return false;
  });
  const stamp=r=>Date.parse(r.created_at)||0;
  const time=r=>r.table==='highlights'?(parents.get(r.id)||[]).reduce((t,n)=>Math.max(t,stamp(n)),stamp(r)):stamp(r);
  separate.sort((a,b)=>(newest?time(b)-time(a):a.page-b.page||
    (a.rects?.[0]?.y??1)-(b.rects?.[0]?.y??1))||time(b)-time(a));
  return separate.flatMap(n=>n.table==='highlights'?[n,...parents.get(n.id)]:[n]);
}
