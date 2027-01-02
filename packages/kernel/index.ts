export * from './types.ts'
export * from './values.ts'
export * from './eval.ts'
export * from './gate.ts'
import type {DiscoveryQuery,Unit,UnitPatch,SlotPtr,SlotBinding} from './types.ts'
import type {Engine} from './eval.ts'
import {mapRefs,type Store} from './values.ts'
export function discover(s:Store,q:DiscoveryQuery,at=s.rev){
  return [...s.live.keys()].map(id=>s.read(id,at)).filter((u):u is Unit=>{
    const c=u?.contract
    if(!u||!c||q.scope!==undefined&&u.parentId!==q.scope||q.readonly&&c.effect&&c.effect!=='none'||q.forModel&&c.disclose==='local_only')return false
    if(q.requireProduces&&!Object.values(c.produces??{}).some(v=>v.role===q.requireProduces?.role&&v.schema===q.requireProduces.schema))return false
    let open=!q.openAcceptRole
    for(const [k,v] of Object.entries(c.accepts??{})){
      const refs:SlotPtr[]=[]
      mapRefs(u.slots[k],r=>refs.push(r))
      if(refs.some(r=>r.atRev!==undefined))return false
      const free=!u.slots[k]||refs.some(r=>r.$ref==='$unbound')
      if(free&&q.openAcceptRole===v.role)open=true
      if(q.boundInputs&&!free&&(!refs.length||refs.some(r=>r.$ref!==q.boundInputs?.[v.role])))return false
    }
    return open
  })
}
export function cloneRecipe(s:Store,id:string,parent:string|null,prefix:string,bindings:Record<string,string>={}){
  const tree=new Set([id]),result:Record<string,UnitPatch>={}
  for(const item of tree)for(const u of s.live.values())if(u.parentId===item)tree.add(u.id)
  for(const item of tree){
    const u=s.live.get(item)!
    const copy=mapRefs(u,r=>({...r,$ref:tree.has(r.$ref)?prefix+r.$ref:bindings[r.$ref]??'$unbound'})) as Unit
    result[prefix+item]={...copy,id:prefix+item,parentId:item===id?parent:prefix+u.parentId,
      root:copy.root?{...copy.root,active:false,epoch:0,pinnedRev:null}:null}
  }
  return result
}
export function takeSnapshot(engine:Engine,p:SlotPtr,mode:'val'|'atRev',opts:{rootId?:string;rev?:number}={}):SlotBinding{
  const atRev=opts.rev??engine.source.rev
  if(!Number.isSafeInteger(atRev)||atRev<0||atRev>engine.source.rev)throw Error('invalid_revision')
  const ref={...p,...opts.rootId?{rootId:opts.rootId}:{},atRev}
  if(mode==='atRev')return {kind:'ref',ref}
  const result=engine.evalSlot(ref)
  if(result.tag!=='ready')throw Error('snapshot_not_ready')
  return {kind:'val',value:structuredClone(result.value)}
}
