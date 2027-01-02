import type {Unit,Changes,SlotBinding,Proposal,UnitPatch} from '@towardyou/kernel'
import {val,ptr,ref,expr} from '@towardyou/ops-std'
export interface Method{
  order:'pre'|'post'|'off'
  pick:'pick_first'|'human_pick'|'none'
  adopt:boolean
  mode:'hide'|'glimpse'|'margin'
  batch:'AB'|'BC'|'ABC'
}
export const initial:Method={order:'off',pick:'pick_first',adopt:false,mode:'hide',batch:'AB'}
export const stageValues={height:1600,offset:0,letter:1000,cameraX:-2000,eyeX:0}
export const material=(slot:string)=>ptr('stage',slot,{live:true})
export function candidates(batch:Method['batch'],baseRev:number):Proposal[]{
  return [...batch].map(id=>({
    tier:'proposal',id,baseRev,readSet:['offset','cameraX','eyeX'].map(material),
    units:{stage:{slots:{height:val(id==='C'?1350:1320),letter:val(id==='B'?800:1000),edition:val(id)}}}
  }))
}
// Rewiring never needs a special branch in the evaluator.
export function connections(m:Method):Record<string,UnitPatch>{
  const pick=m.pick!=='none',checking=m.order!=='off',pre=m.order==='pre'||!pick
  const k=expr('filter',{items:ptr(pre?'source':'choose'),check:ptr('test','out',{lazy:true})})
  const c=expr(pick?m.pick:'pick_first',{items:ptr(checking&&pre?'keep':'source')})
  const end=checking&&(!pre||!pick)?'keep':pick?'choose':'source'
  return {
    partner:{slots:{out:ref(m.adopt?'adopt':end),batch:val(m.batch)}},
    test:{slots:{out:expr('visibility_check',{pair:ptr('pair'),mode:m.mode})}},
    keep:{slots:{out:k}},choose:{slots:{out:c}},
    adopt:{slots:{out:expr('adopt_proposal',{item:ptr(end)})}}
  }
}
export function method(live:Map<string,Unit>):Method{
  const binding=(id:string)=>live.get(id)!.slots.out!
  const link=(id:string)=>{
    const b=binding(id)
    return b.kind==='ref'?b.ref.$ref:b.kind==='expr'?(b.args.item as { $ref:string }).$ref:''
  }
  const args=(id:string)=>{
    const b=binding(id)
    if(b.kind!=='expr')throw Error('invalid_wiring')
    return b
  }
  const adopt=link('partner')==='adopt',last=adopt?link('adopt'):link('partner')
  const prev=(args(last==='choose'?'choose':'keep').args.items as {$ref:string}).$ref
  const batch=live.get('partner')!.slots.batch!
  return {adopt,batch:batch.kind==='val'?batch.value as Method['batch']:'AB',
    pick:last==='choose'||last==='keep'&&prev==='choose'?args('choose').op as Method['pick']:'none',
    order:last==='keep'?prev==='choose'?'post':'pre':last==='choose'&&prev==='keep'?'pre':'off',
    mode:args('test').args.mode as Method['mode']}
}
export const startTask=(epoch:number,rev:number,batch:Method['batch']):Changes=>({
  source:{slots:{out:val(candidates(batch,rev+1))}},
  job:{root:{active:true,kind:'task',target:ptr('partner'),epoch,pinnedRev:rev+1}}
})
export function studio():Changes{
  const observation=(position:string)=>expr('geom_occlusion',{height:material('height'),letter:material('letter'),offset:material('offset'),x:material(position)})
  const units:Record<string,UnitPatch>={}
  function add(id:string,parentId:string|null,slots:Record<string,SlotBinding>,extra:UnitPatch={}){
    units[id]={id,parentId,slots,...extra}
  }
  add('room',null,{title:val('晚归')})
  add('stage','room',Object.fromEntries(Object.entries(stageValues).map(([k,v])=>[k,val(v)])))
  add('controls','room',Object.fromEntries(Object.keys(stageValues).map(k=>[k,expr('length',{value:material(k)})])))
  add('camera','room',{out:observation('cameraX')})
  add('eyes','room',{out:observation('eyeX')})
  add('pair','room',{out:expr('tuple',{front:ptr('camera'),back:ptr('eyes')})},{contract:{produces:{out:{role:'对照',schema:'sight-pair'}}}})
  add('frame','room',{out:expr('tuple',{pair:ptr('pair'),...Object.fromEntries(Object.keys(stageValues).map(k=>[k,material(k)]))})},
    {root:{kind:'view',active:true,target:ptr('frame')}})
  add('job','room',{},{root:{kind:'task',target:ptr('partner'),epoch:0,active:false}})
  add('source','partner',{out:val([])})
  for(const [id,v] of Object.entries(connections(initial)))units[id]={parentId:id==='partner'?'room':'partner',...v}
  return units
}
