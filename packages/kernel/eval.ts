import type {SlotPtr,SlotHandle,Overlay,UnitPatch,Operator,EvalContext,Outcome,AdoptEnvelope,PendingReq} from './types.ts'
import {conflict,encode,digest,object,merge,mapRefs,key,validate,rule,propKey,type Store,type Proposal} from './values.ts'

interface Lane { at:number; horizon?:number; mode:'pin'|'live'|'at'; overlay:Overlay|null; root:string|null; epoch:number }
interface Check { handle:SlotHandle; candidate:Proposal; out:Outcome; approved:boolean }
export interface Finding {id:string;value:unknown;approved:boolean}
const finding=(c:Check):Finding=>({id:c.candidate.id,value:c.out.tag==='ready'?c.out.value:'error',approved:c.approved})
type Dependency = {kind:'slot'; id:string; name:string; binding:string}
  | {kind:'receipt'|'resolution'; id:string; rev:number|undefined}

// A node belongs to one full memo address. Edges retain the incoming pointer:
// distinct pointers can resolve to that same address (notably inside a snapshot).
interface Edge { ptr:SlotPtr; node:Reads }
interface Reads { inputs:Edge[]; probes:Reads[]; local:Dependency[] }

function sources(roots:Edge[]){
  const seen=new Map<Reads,Set<string>>(), result:SlotPtr[]=[]
  function visit({ptr,node}:Edge){
    const via=key(ptr.atRev,ptr.rootId,ptr.live,ptr.lazy)
    const known=seen.get(node)
    if(known?.has(via))return
    result.push(ptr)
    if(known){known.add(via);return}
    seen.set(node,new Set([via]))
    node.inputs.forEach(visit)
  }
  roots.forEach(visit)
  return result
}

function dependencies(root:Reads){
  // Ordinary inputs already contribute their digests. Behind each lazy edge
  // follow both kinds of edges, including shared subgraphs from a memo hit.
  if(!root.probes.length&&root.local.length<2)return root.local
  const seen=new Set<Reads>(), result=new Map<string,Dependency>()
  function visit(node:Reads){
    if(seen.has(node))return
    seen.add(node)
    // Only base reads at the mutable head share a slot stamp. Ledger keys
    // already include owner, epoch, digest and (for decisions) the subkey.
    for(const d of node.local){
      const id=d.kind==='slot'?key(d.kind,d.id,d.name):key(d.kind,d.id)
      result.set(id,d)
    }
    if(node!==root)for(const edge of node.inputs)visit(edge.node)
    node.probes.forEach(visit)
  }
  visit(root)
  return [...result.values()]
}

export class Trace{
  reads=new Map<string,SlotPtr[]>()
  locked=new Set<string>()
  checks:Check[]=[]
  secret=new Set<string>()
  findings(){return this.checks.map(finding)}
}
const envelopes=new WeakSet<object>()
export const signed=(x:unknown):x is AdoptEnvelope=>object(x)&&envelopes.has(x)
const follow=(p:SlotPtr,l:Lane,src:Store):Lane=>{
  if(p.atRev!==undefined){
    const horizon=Math.min(p.atRev,l.horizon??src.rev)
    const owner=p.rootId??(src.read(p.$ref,horizon)?.root?.kind==='task'?p.$ref:l.root)
    const spec=owner?src.read(owner,horizon)?.root:null
    const task=spec?.kind==='task'?spec:null
    const pin=task?.pinnedRev
    return {mode:pin==null?'at':'pin',at:pin??horizon,horizon,root:task?owner:null,epoch:task?.epoch??0,overlay:null}
  }
  if(p.live&&l.mode==='pin')return {...l,mode:l.horizon==null?'live':'at',at:l.horizon??src.rev}
  return l
}
const error=(e:unknown)=>conflict(e instanceof Error?e.message:'invalid_input')
export class Engine {
  source:Store
  ops:Readonly<Record<string,Operator>>
  cache=new Map<string,{input:string;out:Outcome;deps:Dependency[];findings:Finding[]}>()
  counts=new Map<string,number>()
  constructor(source:Store,ops:Record<string,Operator>){this.source=source;this.ops=ops}
  private unchanged(d:Dependency){
    if(d.kind==='slot')return encode(this.source.live.get(d.id)?.slots[d.name]??null)===d.binding
    return this.source[d.kind](d.id)?.rev===d.rev
  }
  // Include lazy edges that a pure operator did not need to force this round.
  inspect(rootId:string,scope?:SlotPtr){
    const r=this.source.live.get(rootId)?.root,seen=new Set<string>(),tr=new Trace()
    if(!r)return tr
    const walk=(p:SlotPtr,parent:Lane,inScope:boolean)=>{
      const l=follow(p,parent,this.source)
      const match=inScope||p.$ref===scope?.$ref&&p.slot===scope.slot
      const k=key(p.$ref,p.slot,l.at,l.mode,l.horizon,match)
      if(seen.has(k))return
      seen.add(k)
      const u=this.source.read(p.$ref,l.at),binding=u?.slots[p.slot]
      if(match&&u?.contract?.disclose==='local_only')tr.secret.add(p.$ref)
      if(l.mode==='pin')tr.locked.add(key(p.$ref,p.slot))
      if(binding?.kind!=='val')mapRefs(binding,t=>walk(t,l,match))
    }
    walk(r.target,{root:rootId,epoch:r.epoch??0,mode:r.pinnedRev==null?'live':'pin',at:r.pinnedRev??this.source.rev,overlay:null},!scope)
    return tr
  }
  evalSlot(ptr:SlotPtr,overlay:Overlay|null=null,rootId:string|null=null,trace?:Trace,report?:Finding[]):Outcome{
    const src=this.source, head=src.rev, root=rootId?src.live.get(rootId)?.root:null
    const pin=root?.kind==='task'?root.pinnedRev:null, epoch=root?.epoch??0
    const base:Lane={at:pin??head,mode:pin==null?'live':'pin',overlay,root:rootId,epoch}
    const memo=new Map<string,{out:Outcome;node:Reads}>(),stack=new Set<string>(),ids=new Map<Overlay,string>()
    const token=(ov:Overlay|null)=>{
      if(!ov)return ''
      if(!ids.has(ov))ids.set(ov,ov.tier==='scratch'?encode(ov):propKey(ov))
      return ids.get(ov)
    }
    const evaluate=(p:SlotPtr,l:Lane,caller?:Reads):Outcome=>{
      const roots:Edge[]=[]
      const out=walk(p,l,roots)
      if(roots[0]&&caller)caller.probes.push(roots[0].node)
      return {...out,provenance:sources(roots)}
    }
    const walk=(p:SlotPtr,parent:Lane,edges:Edge[]):Outcome=>{
      if(p.$ref==='$unbound')return conflict('unbound_external_ref')
      const l=follow(p,parent,src), {at,mode,overlay:ov}=l, id=p.$ref,n=p.slot
      if(!Number.isSafeInteger(at)||at<0||at>head)return conflict('invalid_revision')
      const bucket=key(rootId,root?.kind,epoch,l.root,l.epoch,mode,l.horizon,mode==='live'?null:at,id,n)
      const address=key(bucket,at,token(ov))
      if(mode==='pin')trace?.locked.add(key(id,n))
      if(stack.has(address)||stack.size>128)return conflict('cycle_detected')
      const hit=memo.get(address)
      const node:Reads=hit?.node??{inputs:[],probes:[],local:[]}
      edges.push({ptr:p,node})
      if(hit)return hit.out
      const u=src.read(id,at)
      // Whether a proposal can shadow a ref depends on the entire baseline rule chain.
      const readBinding=(r:SlotPtr)=>{
        const binding=(r===p?u:src.read(r.$ref,at))?.slots[r.slot]
        if(ov&&mode==='live'){
          if(trace&&ov.tier==='proposal'){
            const k=token(ov)!
            if(!trace.reads.has(k))trace.reads.set(k,[])
            trace.reads.get(k)!.push(r)
          }else if(!trace&&!overlay){
            node.local.push({kind:'slot',id:r.$ref,name:r.slot,binding:encode(binding??null)})
          }
        }
        return binding
      }
      if(u?.contract?.disclose==='local_only')trace?.secret.add(id)
      const patch=ov&&Object.hasOwn(ov.units,id)&&mode!=='pin'?ov.units[id]:undefined
      const done=(out:Outcome)=>{
        stack.delete(address)
        memo.set(address,{out,node})
        return out
      }
      let unit=u
      if(patch!==undefined&&ov?.tier==='proposal'){
        if(!rule(src,p,at,new Set(),readBinding))unit=merge(id,u,patch)
      }else{
        if(ov&&mode==='live')readBinding(p)
        if(patch!==undefined)unit=merge(id,u,patch)
      }
      const b=unit&&Object.hasOwn(unit.slots,n)?unit.slots[n]:null
      if(!b)return done(conflict('missing_slot',p))
      stack.add(address)
      // Scratch memoization is confined to this call. No persistent digest is needed.
      const hash=ov?.tier==='scratch'?JSON.stringify:digest
      const ok=(value:unknown):Outcome=>({tag:'ready',value,digest:hash(value),provenance:[]})
      if(b.kind==='val')return done(ok(b.value))
      if(b.kind==='ref')return done(walk(b.ref,l,node.inputs))
      const op=Object.hasOwn(this.ops,b.op)?this.ops[b.op]:undefined
      if(!op)return done(conflict('unknown_operator',b.op))
      const handles=new WeakMap<SlotHandle,SlotPtr>(), waits:PendingReq[]=[],inputs:string[]=[]
      let bad:Outcome|undefined
      const args=mapInputs(b.args,r=>{
        if(r.lazy){
          if(r.$ref==='$unbound')bad=conflict('unbound_external_ref')
          const h:SlotHandle=Object.freeze({__brand:'SlotHandle',target:Object.freeze({...r})})
          handles.set(h,r);return h
        }
        const v=walk(r,l,node.inputs)
        if(v.tag==='conflict')bad=v
        else if(v.tag==='pending')waits.push(...v.requests)
        else {inputs.push(v.digest);return v.value}
      }) as Record<string,unknown>
      if(bad)return done(bad)
      if(waits.length)return done({tag:'pending',requests:[...new Map(waits.map(q=>[encode(q),q])).values()],provenance:[]})
      const raw=hash([b,inputs]), cacheable=!trace&&!overlay&&!ov&&!op.allowAdopt
      const prev=cacheable?this.cache.get(bucket):null
      if(prev?.input===raw&&prev.deps.every(d=>this.unchanged(d))){
        report?.push(...prev.findings)
        return done(prev.out)
      }
      this.counts.set(b.op,(this.counts.get(b.op)??0)+1)
      const history=l.horizon, marks:unknown[]=[],checks:Check[]=[]
      const input=()=>marks.length?hash([raw,marks]):raw
      const handle=(h:SlotHandle)=>{const r=handles.get(h);if(!r)throw Error('invalid_handle');return r}
      const lookup=(actor?:string,sub?:string)=>{
        const k=key(l.root,l.epoch,id,n,input(),sub??null)
        const row=src.resolution(k,history)
        if(history===undefined)node.local.push({kind:'resolution',id:k,rev:row?.rev})
        return row&&(!actor||actor===row.actor)?row.outcome:null
      }
      const ctx:EvalContext={
        unitId:id,slot:n,epoch:l.epoch,rootId:l.root,rootKind:root?.kind??null,inputDigest:raw,overlay:ov,
        lookupResolution:lookup,
        lookupReceipt:(d,h)=>{
          const r=h?handle(h):p
          const owner=h?follow(r,l,src):l
          const k=key(owner.root,owner.epoch,r.$ref,r.slot,d),row=src.receipt(k,owner.horizon)
          if(owner.horizon===undefined)node.local.push({kind:'receipt',id:k,rev:row?.rev})
          return row??null
        },
        mintAdopt(proposal){
          if(!op.allowAdopt||b.op!=='adopt_proposal')throw Error('uncommissioned_adoption')
          validate(proposal,history??head)
          if(proposal.tier!=='proposal')throw Error('invalid_proposal')
          const envelope:AdoptEnvelope={__brand:'AdoptEnvelope',kind:'adopt_proposal',proposal}
          envelopes.add(envelope);return Object.freeze(envelope)
        },
        evalInOverlay(h,candidate){
          const target=handle(h)
          validate(candidate,history??head)
          const out=evaluate(target,{...l,overlay:candidate},node)
          marks.push([target,token(candidate),out.tag==='ready'?out.digest:out])
          if(candidate.tier==='proposal'){
            const check={handle:h,candidate,out,approved:false}
            checks.push(check);trace?.checks.push(check)
          }
          return out
        },
        approveUnknown(h,c,sub){
          const answer=lookup('human',sub)
          const item=checks.find(t=>t.handle===h&&t.candidate===c)
          if(!item||sub!==unknownKey(handle(h),c)||answer?.tag!=='ready'||answer.value!==true)return false
          item.approved=true;return true
        }
      }
      let out:Outcome
      try{
        const v=op.get(args,ctx)
        if(v.tag==='ready')out=ok(v.value)
        else if(v.tag==='conflict')out=conflict(v.reason,v.evidence)
        else {
          const requests=('requests'in v?v.requests:[v]).map(q=>({...q,unitId:id,slot:n,rootId:l.root,epoch:l.epoch,rootKind:history===undefined?root?.kind??null:null,
            pinnedRev:mode==='pin'?at:null,inputDigest:input(),overlayTier:ov?.tier??('overlayTier'in q?q.overlayTier:null)}))
          out={tag:'pending',requests,provenance:[]}
        }
      }catch(e){out=error(e)}
      const findings=checks.map(finding)
      report?.push(...findings)
      if(cacheable){
        if(this.cache.size>=4096)this.cache.delete(this.cache.keys().next().value!)
        this.cache.set(bucket,{input:raw,out,deps:dependencies(node),findings})
      }
      return done(out)
    }
    try{if(overlay)validate(overlay,head);return evaluate(ptr,base)}catch(e){return error(e)}
  }
  pull(id:string,ov:Overlay|null=null,trace?:Trace,report?:Finding[]){
    const r=this.source.live.get(id)?.root
    return r?.active?this.evalSlot(r.target,r.kind==='view'?ov:null,id,trace,report):conflict('inactive_root')
  }
  stabilize(ov:Overlay|null=null){
    return Object.fromEntries([...this.source.roots].map(id=>[id,this.pull(id,ov)]))
  }
  put(ptr:SlotPtr,value:unknown,scratch:Overlay):Overlay{
    if(scratch.tier!=='scratch')throw Error('readonly')
    const units:Record<string,UnitPatch|null>={...scratch.units}, stack=new Set<string>()
    const set=(p:SlotPtr,x:unknown)=>{
      if(p.atRev!==undefined||stack.has(key(p.$ref,p.slot)))throw Error('readonly_or_cycle')
      encode(x)
      const id=p.$ref,s=p.slot,b=merge(id,this.source.live.get(id),units[id])?.slots[s]
      if(!b)throw Error('missing_slot')
      stack.add(key(id,s))
      if(b.kind==='val'){
        if(typeof x!=='number'||!Number.isFinite(x)||!Number.isFinite(b.value))throw Error('non_finite')
        units[id]={...units[id],slots:{...units[id]?.slots,[s]:{kind:'val',value:x}}}
      }else if(b.kind==='ref')set(b.ref,x)
      else{
        const op=this.ops[b.op]
        if(!op?.put)throw Error('irreversible')
        const args=mapRefs(b.args,r=>{
          const v=this.evalSlot(r,{...scratch,units})
          if(v.tag!=='ready'||v.provenance.some(t=>t.atRev!==undefined))throw Error('readonly_or_missing')
          encode(v.value);return v.value
        })
        for(const w of op.put(b.args,args as Record<string,unknown>,x))set(w.ref,w.value)
      }
      stack.delete(key(id,s))
    }
    set(ptr,value);return {...scratch,units}
  }
}
export const unknownKey=(r:SlotPtr,p:Proposal)=>'unk:'+digest([r,propKey(p)])

// Proposal.readSet describes a later CAS. Its pointers are not eager inputs.
function mapInputs(args:Record<string,unknown>,f:(p:SlotPtr)=>unknown){
  const visit=(v:unknown):unknown=>{
    if(object(v)&&v.tier==='proposal')return v
    if(Array.isArray(v))return v.map(visit)
    if(object(v)&&!('$ref' in v))return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,visit(x)]))
    return mapRefs(v,f)
  }
  return visit(args)
}
