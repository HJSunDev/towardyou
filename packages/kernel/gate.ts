import {Engine,Trace,signed,type Finding} from './eval.ts'
import {object,key,callKey,rule,propKey,ready,digest,validate,conflict,mapRefs,type Writer,type Proposal} from './values.ts'
import type {PendingReq,PromotionAuth,ReceiptRow,UnitPatch,RootSpec} from './types.ts'
export interface Adoption {
  atRev:number; epoch:number; pinnedRev:number; selected:string; checks:Finding[]
}
const deny=(why:string):never=>{throw Error(why)}
const active=(s:Writer,id:string,epoch:number)=>{
  const r=s.live.get(id)?.root
  if(!r?.active||r.kind!=='task'||(r.epoch??0)!==epoch)throw Error('stale_epoch_or_inactive_root')
  return r
}
export class Gate{
  store:Writer
  engine:Engine
  inFlight=new Set<string>()
  // Optional host-designated output. Only facts from the fresh pull cross this boundary.
  readonly recordSlots=new Map<string,string>()
  constructor(s:Writer,e:Engine){this.store=s;this.engine=e}
  completion(id:string,r:RootSpec,p:Proposal,tr:Trace):UnitPatch{
    const root={...r,active:false},slot=this.recordSlots.get(id)
    if(!slot)return {root}
    if(rule(this.store,{$ref:id,slot}))throw Error('forbidden_rule_mutation')
    const value:Adoption={atRev:this.store.rev,epoch:r.epoch??0,pinnedRev:r.pinnedRev??this.store.rev,
      selected:p.id,checks:tr.findings()}
    return {root,slots:{[slot]:{kind:'val',value}}}
  }
  private pending(q:PendingReq,kind:PendingReq['kind']){
    if(q.overlayTier!=null)deny('blocked_in_overlay')
    if(!q.rootId||q.rootKind!=='task')throw Error('blocked_non_task_root')
    active(this.store,q.rootId,q.epoch)
    if(this.store.resolution(callKey(q)))deny('already_resolved')
    const tr=new Trace(),out=this.engine.pull(q.rootId,null,tr)
    if(out.tag!=='pending')throw Error(out.tag==='conflict'?'task_in_conflict':'no_matching_pending_'+kind)
    const real=out.requests.find(r=>r.kind===kind&&callKey(r)===callKey(q)&&r.overlayTier===null)
    if(!real)throw Error('no_matching_pending_'+kind)
    if(kind==='model'&&this.engine.inspect(q.rootId,{$ref:real.unitId,slot:real.slot}).secret.size)deny('local_only_disclosure_blocked')
    return real
  }
  private save(q:PendingReq,actor:'human'|'model',v:unknown){
    this.store.write({},{callKey:callKey(q),actor,outcome:ready(v),rev:this.store.rev+1})
  }
  resolveHuman(q:PendingReq,answer:unknown,actor:string){
    if(!object(q)||arguments.length!==3)deny('blocked_non_task_root')
    if(actor!=='human')deny('uncommissioned_actor')
    const r=this.pending(q,'human')
    if(r.options&&!r.options.some(x=>digest(x)===digest(answer)))deny('invalid_option')
    this.save(r,'human',answer)
  }
  async dispatchModel(q:PendingReq,send:(data:unknown)=>Promise<unknown>,accept:(value:unknown)=>boolean){
    const r=this.pending(q,'model'),id=callKey(r)
    if(this.inFlight.has(id))deny('already_in_flight')
    this.inFlight.add(id)
    try{this.resolveModel(r,await send(structuredClone(r.payload)),accept)}
    finally{this.inFlight.delete(id)}
  }
  resolveModel(q:PendingReq,value:unknown,accept:(value:unknown)=>boolean){
    const r=this.pending(q,'model')
    const scan=(x:unknown)=>{
      if(!object(x)&&!Array.isArray(x))return
      if(object(x)){
        if(x.kind==='adopt_proposal')deny('forged_adopt_envelope')
        if(x.tier==='proposal'){validate(x,this.store.rev);if(x.tier==='proposal')this.restrict(x)}
      }
      Object.values(x).forEach(scan)
    }
    scan(value)
    if(!accept(value))deny('invalid_model_output')
    this.save(r,'model',value)
  }
  async releaseExternal(q:PendingReq,signoff:{actor:'human';rootId:string;epoch:number;payloadDigest:string},send:(data:unknown)=>Promise<string>){
    const r=this.pending(q,'external')
    if(!r.payloadDigest||signoff.actor!=='human'||signoff.rootId!==r.rootId||signoff.epoch!==r.epoch||
      q.payloadDigest!==r.payloadDigest||signoff.payloadDigest!==r.payloadDigest)deny('invalid_signoff')
    const intentKey=key(r.rootId,r.epoch,r.unitId,r.slot,r.payloadDigest)
    if(this.store.receipt(intentKey))deny('already_released')
    const mark=(state:ReceiptRow['state'],detail:string)=>{
      this.store.write({},{intentKey,state,detail,rev:this.store.rev+1})
    }
    mark('in_flight','')
    let response
    try{response=await send(structuredClone(r.payload))}catch{response=null}
    response?mark('confirmed',response):mark('unknown','unknown_external_outcome')
  }
  private restrict(p:Proposal,tr?:Trace){
    const s=this.store
    for(const [id,x] of Object.entries(p.units)){
      const u=s.live.get(id)
      if(x?.root!==undefined||!x&&u?.root)deny('forbidden_root_mutation')
      if(x?.contract?.disclose==='local_only'||u?.contract?.disclose==='local_only')deny('forbidden_local_only_mutation')
      mapRefs(x,r=>{if(s.live.get(r.$ref)?.contract?.disclose==='local_only')deny('forbidden_local_only_reference')})
      for(const slot of Object.keys((x?x.slots:u?.slots)??{})){
        if(rule(s,{$ref:id,slot})||tr?.locked.has(key(id,slot)))deny('forbidden_rule_mutation')
      }
      if(tr&&(!x||x.contract||x.parentId!==undefined)&&[...tr.locked].some(k=>JSON.parse(k)[0]===id))deny('forbidden_rule_mutation')
    }
  }
  promoteProposal(p:Proposal,auth:PromotionAuth){
    const s=this.store, tr=new Trace()
    if(!auth||auth.rootKind!=null&&auth.rootKind!=='task'&&!(auth.actor==='human'&&auth.rootKind==='human'))deny('blocked_non_task_root')
    validate(p,s.rev)
    if(p.tier!=='proposal')deny('invalid_proposal')
    const changes:Record<string,UnitPatch|null>={...p.units}
    if(auth.actor!=='human'){
      if(!auth.rootId||auth.epoch==null||auth.actor&&auth.actor!=='task')deny('blocked_non_task_root')
      this.restrict(p)
      const r=active(s,auth.rootId,auth.epoch)
      tr.locked=this.engine.inspect(auth.rootId).locked
      const out=this.engine.pull(auth.rootId,null,tr)
      this.restrict(p,tr)
      const k=propKey(p),checks=tr.checks.filter(t=>propKey(t.candidate)===k)
      const diff=s.changed(p,tr.reads.get(k)??[])
      if(diff)return conflict('cas_slot_conflict',diff)
      if(checks.some(t=>t.out.tag!=='ready'||!(t.out.value===true||t.out.value==='unknown'&&t.approved)))deny('unpassed_overlay_validation')
      if(out.tag!=='ready')throw Error(out.tag==='conflict'?'task_in_conflict':'unselected_proposal')
      if(!signed(out.value))throw Error('uncommissioned_adoption')
      if(propKey(out.value.proposal)!==k)deny('unselected_proposal')
      const finish=this.completion(auth.rootId,r,p,tr)
      changes[auth.rootId]={...changes[auth.rootId],...finish,slots:{...changes[auth.rootId]?.slots,...finish.slots}}
    }else{
      const diff=s.changed(p,[])
      if(diff)return conflict('cas_slot_conflict',diff)
    }
    return ready(s.write(changes))
  }
  stepHost(){
    const outcomes=this.engine.stabilize(),before=this.store.rev
    for(const [id,out] of Object.entries(outcomes)){
      const r=this.store.live.get(id)?.root
      if(r?.kind!=='task'||out.tag!=='ready'||!signed(out.value))continue
      try{
        const result=this.promoteProposal(out.value.proposal,{rootId:id,epoch:r.epoch??0})
        if(result.tag==='conflict')outcomes[id]=result
      }catch(e){outcomes[id]=conflict((e as Error).message)}
    }
    if(this.store.rev!==before)for(const id of this.store.roots)
      if(this.store.live.get(id)?.root?.kind!=='task')outcomes[id]=this.engine.pull(id)
    return {outcomes}
  }
}
