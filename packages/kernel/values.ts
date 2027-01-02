import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type {Unit, Overlay, UnitPatch, SlotPtr, SlotBinding, Outcome, PendingReq, ReceiptRow, ResolutionRow} from './types.ts'
export type Proposal=Extract<Overlay,{tier:'proposal'}>
export type Changes=Overlay['units']
export type Entry=ResolutionRow|ReceiptRow
export interface Store {
  rev:number
  live:Map<string,Unit>
  roots:Set<string>
  read(id:string,at:number):Unit|undefined
  resolution(key:string,at?:number):ResolutionRow|undefined
  receipt(key:string,at?:number):ReceiptRow|undefined
}
export interface Writer extends Store {
  write(units:Changes,row?:Entry):number
  changed(p:Proposal,reads:SlotPtr[]):unknown
}
export function object(x:unknown):x is Record<string,unknown>{
  return typeof x==='object'&&x!==null&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null)
}
export const isPtr=(x:unknown):x is SlotPtr=>object(x)&&typeof x.$ref==='string'&&typeof x.slot==='string'
export function mapRefs(x:unknown,fn:(p:SlotPtr)=>unknown):unknown{
  if(isPtr(x))return fn(x)
  if(Array.isArray(x))return x.map(v=>mapRefs(v,fn))
  if(object(x))return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,mapRefs(v,fn)]))
  return x
}
export function encode(x:unknown):string{
  return JSON.stringify(x,(_,v:unknown)=>{
    if(typeof v==='number'&&!Number.isFinite(v))throw Error('non_finite')
    if(object(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]]))
    return v
  })
}
export const hash=(v:Uint8Array)=>bytesToHex(sha256(v))
export const digest=(v:unknown)=>hash(new TextEncoder().encode(encode(v)))
export const key=(...args:unknown[])=>JSON.stringify(args)
export const callKey=(q:PendingReq)=>key(q.rootId,q.epoch,q.unitId,q.slot,q.inputDigest,q.subKey??null)
export const propKey=(p:Proposal)=>digest([p.id,p.baseRev,p.units,p.readSet??[]])
export const conflict=(reason:string,evidence?:unknown):Outcome=>({tag:'conflict',reason,evidence,provenance:[]})
export const ready=(value:unknown):Outcome=>({tag:'ready',value,digest:digest(value),provenance:[]})
export function validate(x:unknown,horizon:number):asserts x is Overlay{
  if(!object(x)||!object(x.units)||typeof x.id!=='string'||!['proposal','scratch'].includes(String(x.tier)))throw Error('invalid_proposal')
  if(x.tier==='proposal'&&!(typeof x.baseRev==='number'&&Number.isSafeInteger(x.baseRev)&&x.baseRev>=0&&x.baseRev<=horizon))throw Error('invalid_base_rev')
  if(x.readSet!==undefined&&(!Array.isArray(x.readSet)||!x.readSet.every(isPtr)))throw Error('invalid_proposal')
  for(const [id,p] of Object.entries(x.units)){
    if(!id||p!==null&&(!object(p)||p.id!==undefined&&p.id!==id||p.slots!==undefined&&!object(p.slots)))throw Error('invalid_proposal')
    if(!p)continue
    if(object(p.slots))for(const v of Object.values(p.slots)){
      if(v===null)continue
      if(!object(v)||!(v.kind==='val'&&Object.hasOwn(v,'value')||v.kind==='ref'&&isPtr(v.ref)||
        v.kind==='expr'&&typeof v.op==='string'&&object(v.args)))throw Error('invalid_proposal')
    }
  }
}
export function merge(id:string,u:Unit|undefined,p:UnitPatch|null|undefined):Unit|undefined{
  if(p===null)return
  if(!p)return u
  const slots={...u?.slots}
  for(const [name,v] of Object.entries(p.slots??{})){
    if(!v)delete slots[name]
    else Object.defineProperty(slots,name,{value:v,writable:true,enumerable:true,configurable:true})
  }
  return {parentId:null,...u,...p,slots,id}
}
export function rule(s:Store,ptr:SlotPtr,at=s.rev,seen=new Set<string>(),
  read?:(p:SlotPtr)=>SlotBinding|undefined):boolean{
  const k=key(ptr.$ref,ptr.slot,at)
  if(seen.has(k))return true
  seen.add(k)
  const b=read?read(ptr):s.read(ptr.$ref,at)?.slots[ptr.slot]
  if(b?.kind!=='ref')return b?.kind==='expr'
  // A frozen suffix cannot acquire new live dependencies, even at today's head.
  if(b.ref.atRev!==undefined)return rule(s,b.ref,Math.min(at,b.ref.atRev),seen)
  return rule(s,b.ref,at,seen,read)
}
