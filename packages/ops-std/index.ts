import {digest,object,unknownKey,validate,type Operator,type OpOutput,type SlotPtr,type SlotHandle,type Proposal,type EvalContext} from '@towardyou/kernel'

const ok=(value:unknown)=>({tag:'ready',value} as const)
const fail=(reason:string,evidence?:unknown)=>({tag:'conflict',reason,evidence} as const)
export interface Observation {visible:number; contact:boolean}
export interface Pair {front:Observation; back:Observation}
export interface SetData {height:number;offset:number;letter:number;pair:Pair;eyeX:number;cameraX:number}
const num=(x:unknown)=>{
  if(typeof x!=='number'||!Number.isSafeInteger(x)||Math.abs(x)>100000)throw Error('invalid_measure')
  return x
}
// Millimetres doubled at the halfway plane. Intersection uses safe integers;
// division only produces a display ratio, never a rounded pass threshold.
export function observe(height:number,offset:number,letter:number,x:number):Observation{
  const x1=x-200,x2=x+200,y1=1600+letter-100,y2=y1+200
  const left=2*(offset-800),right=2*(offset+800),top=height*2
  const w=Math.max(0,Math.min(right,x2)-Math.max(left,x1))
  const h=Math.max(0,Math.min(top,y2)-Math.max(0,y1))
  return {visible:(80000-w*h)/80000,contact:w>0&&[y1,y2].includes(top)||h>0&&[left,right].some(e=>e===x1||e===x2)}
}
function filter(a:Record<string,unknown>,ctx:EvalContext):OpOutput{
  const raw=a.items??a.item
  const list:unknown[]=Array.isArray(raw)?raw:[raw]
  const passed:Proposal[]=[], dropped:string[]=[], pending=[]
  const check=a.check as SlotHandle
  // Seal the full overlay trace before looking up any per-item decision.
  const checked=list.map(p=>{
    validate(p,Number.MAX_SAFE_INTEGER)
    if(p.tier!=='proposal')throw Error('invalid_proposal')
    return {p,result:ctx.evalInOverlay(check,p)}
  })
  for(const {p,result} of checked){
    if(result.tag==='ready'&&result.value===true){passed.push(p);continue}
    if(result.tag==='ready'&&result.value==='unknown'){
      const subKey=unknownKey(check.target,p)
      const reply=ctx.lookupResolution('human',subKey)
      if(reply?.tag!=='ready'){
        pending.push({kind:'human' as const,subKey,options:[true,false],payload:{check:check.target,candidate:p},
          unitId:ctx.unitId,slot:ctx.slot,epoch:ctx.epoch,rootId:ctx.rootId,rootKind:ctx.rootKind,
          overlayTier:ctx.overlay?.tier??null,inputDigest:ctx.inputDigest})
        continue
      }
      if(reply.value===true&&ctx.approveUnknown(check,p,subKey)){passed.push(p);continue}
    }
    dropped.push(p.id)
  }
  if(pending.length)return {tag:'pending',requests:pending}
  if(!passed.length)return fail('all_filtered',dropped)
  return ok(Array.isArray(raw)?passed:passed[0])
}
function pick(items:unknown,ctx:EvalContext,ask:boolean):OpOutput{
  if(!Array.isArray(items)||!items.length)return fail('empty')
  if(!ask)return ok(items[0])
  const choices=items.map((x:unknown)=>object(x)&&typeof x.id==='string'?x.id:x)
  const reply=ctx.lookupResolution('human')
  if(reply?.tag!=='ready')return {tag:'pending',kind:'human',options:choices,payload:{choices}}
  const idx=choices.findIndex(v=>digest(v)===digest(reply.value))
  return idx<0?fail('invalid_option'):ok(items[idx])
}
const length:Operator={
  get:({value})=>ok(num(value)),
  put:(raw,_,desired)=>[{ref:raw.value as SlotPtr,value:num(desired)}]
}
export const operators:Record<string,Operator>={
  length, tuple:{get:a=>ok(a)},
  geom_occlusion:{get:a=>ok(observe(num(a.height),num(a.offset),num(a.letter),num(a.x)))},
  visibility_check:{get:({pair,mode})=>{
    const {front,back}=pair as Pair
    if(front.visible!==1)return ok(false)
    if(mode==='glimpse')return ok(back.visible>0&&back.visible<1)
    if(mode!=='hide'&&mode!=='margin')return fail('invalid_condition')
    if(back.visible!==0)return ok(false)
    // Contact affects only the explicitly requested clearance judgement.
    return ok(mode==='margin'&&back.contact?'unknown':true)
  }},
  filter:{dynamicOverlay:true,get:filter},
  pick_first:{get:({items},ctx)=>pick(items,ctx,false)},
  human_pick:{get:({items},ctx)=>pick(items,ctx,true)},
  choose_one_or_ask:{get:({items},ctx)=>pick(items,ctx,Array.isArray(items)&&items.length>1)},
  adopt_proposal:{allowAdopt:true,get:({item},ctx)=>{
    if(Array.isArray(item))return fail('unpicked_proposal_list')
    validate(item,Number.MAX_SAFE_INTEGER)
    return item.tier==='proposal'?ok(ctx.mintAdopt(item)):fail('invalid_proposal')
  }},
  text_claim_check:{get:({source,claim})=>{
    if(typeof source!=='string'||typeof claim!=='string')return ok('unknown')
    const digits=(s:string)=>s.match(/\d+(?:\.\d+)?%?/g)?.join('|')
    return ok(digits(source)===digits(claim)&&(!source.includes('争取')||claim.includes('争取')))
  }},
  model_request:{get:(args,ctx)=>{
    const messages:unknown[]=[]
    for(let i=0;i<4;i++){
      const subKey='m'+i,ans=ctx.lookupResolution('model',subKey)
      if(!ans)return {tag:'pending',kind:'model',subKey,payload:{args,messages}}
      if(ans.tag!=='ready'||!object(ans.value)||ans.value.kind!=='clarify')return ans
      const reply=ctx.lookupResolution('human','h'+i)
      if(reply?.tag!=='ready')return {tag:'pending',kind:'human',subKey:'h'+i,payload:ans.value}
      messages.push([ans.value,reply.value])
    }
    return fail('clarification_limit')
  }}
}
export const val=(value:unknown)=>({kind:'val',value} as const)
export const ptr=($ref:string,slot='out',options:Partial<SlotPtr>={}):SlotPtr=>({$ref,slot,...options})
export const ref=(id:string,slot='out')=>({kind:'ref',ref:ptr(id,slot)} as const)
export const expr=(op:string,args:Record<string,unknown>)=>({kind:'expr',op,args} as const)
export const scratch=(baseRev:number)=>({id:'gesture',tier:'scratch',baseRev,units:{}} as const)
