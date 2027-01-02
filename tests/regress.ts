import assert from 'node:assert/strict'
import {Engine,Gate,digest,encode,key,cloneRecipe,discover,signed,validate,type Proposal,type Operator,type Outcome,type SlotBinding} from '@towardyou/kernel'
import {SQLite} from '@towardyou/kernel/sqlite'
import {operators,ptr,expr,ref,val,observe,scratch} from '@towardyou/ops-std'
import {studio,connections,startTask,candidates,initial,type Method} from '@towardyou/bootstrap'
import {verifyCutoff} from './cutoff.ts'
import {verifyIdentity} from './identity.ts'
import {verifySharedInput} from './shared-input.ts'
const start=performance.now()
const s=new SQLite(),e=new Engine(s,operators),g=new Gate(s,e)
const value=(out:Outcome)=>{
  assert(out.tag==='ready',encode(out));return out.value
}
const pending=(out:Outcome,n=0)=>{
  assert(out.tag==='pending',encode(out));return out.requests[n]!
}
function reason(out:Outcome){
  assert(out.tag==='conflict',encode(out));return out.reason
}
function task(id:string,unit=id,epoch=1){
  return {kind:'task',active:true,epoch,target:ptr(unit)} as const
}
function invoke(w:Partial<Method>){
  s.write(connections({...initial,...w}))
  s.write(startTask((s.live.get('job')?.root?.epoch??0)+1,s.rev,w.batch??'AB'))
  return e.pull('job')
}
function choose(out:Outcome){return value(out) as Proposal}
const propose=(id:string,units:Proposal['units']):Proposal=>({id,units,tier:'proposal',baseRev:s.rev})
function offer(id:string,out:SlotBinding){
  s.write({[id]:{root:task(id),slots:{out}}})
  return e.pull(id)
}

assert.equal(digest({b:-0,a:[undefined,null],c:undefined}),digest({a:[null,null],b:0}))
assert.notEqual(key('a:b','c|d'),key('a','b:c|d'))
assert.throws(()=>digest([Infinity]))
assert.throws(()=>s.write({x:{id:'y'}}),/invalid_proposal/)
assert.throws(()=>validate({tier:'proposal',id:'p',baseRev:-1,units:{}},s.rev),/invalid_base_rev/)
assert.equal(s.rev,0)
s.write(studio())
assert.equal(s.db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table'").get()?.n,5)
for(const [height,letter,back] of [[1600,1000,0],[1320,1000,.30],[1320,800,0],[1349,1000,.01],[1100,1000,1]] as const){
  assert.equal(observe(height,0,letter,0).visible,back)
  assert.equal(observe(height,0,letter,-2000).visible,1)
}
assert(observe(1350,0,1000,0).contact)
assert(!observe(1349,0,1000,0).contact)
assert.equal(observe(1600,150,1000,2000).visible,.75)
const before=s.rev
const drag=performance.now()
for(let i=0;i<600;i++){
  const h=1000+Math.abs(300-i)*3
  const ov=e.put(ptr('controls','height'),h,scratch(before))
  assert.equal(value(e.evalSlot(ptr('controls','height'),ov)),h)
  const res=value(e.pull('frame',ov)) as {height:number}
  assert.equal(res.height,h)
}
console.log('600 scratch put/get ms',Math.round(performance.now()-drag))
assert.equal(s.rev,before)
assert.equal(value(e.evalSlot(ptr('stage','height'))),1600)
assert.throws(()=>e.put(ptr('stage','height',{atRev:1}),0,scratch(1)),/readonly/)
assert.throws(()=>e.put(ptr('controls','height'),NaN,scratch(1)),/non_finite/)
assert.throws(()=>e.put(ptr('eyes'),NaN,scratch(1)))
assert.throws(()=>e.put(ptr('eyes'),0,scratch(1)),/irreversible/)
const a=choose(invoke({}))
assert.equal(a.id,'A')
const epoch=()=>s.live.get('job')!.root!.epoch!
const auth=()=>({rootId:'job',epoch:epoch()})
assert.throws(()=>g.promoteProposal(a,auth()),/uncommissioned_adoption/)
const rev=s.rev
g.stepHost();assert.equal(s.rev,rev)
assert.equal(reason(invoke({order:'post'})),'all_filtered')
assert.equal(choose(invoke({order:'pre'})).id,'B')
assert.equal(choose(invoke({order:'pre',mode:'glimpse'})).id,'A')
assert.equal(reason(invoke({order:'pre',pick:'none',adopt:true})),'unpicked_proposal_list')
const lone=value(invoke({order:'pre',pick:'none'})) as Proposal[]
assert.deepEqual(lone.map(p=>p.id),['B'])
assert.throws(()=>g.promoteProposal(lone[0]!,auth()),/uncommissioned_adoption/)
const geometric=value(invoke({order:'pre',batch:'BC',pick:'none'})) as Proposal[]
assert.deepEqual(geometric.map(x=>x.id),['B','C'])
assert.equal(reason(invoke({order:'pre',batch:'BC',mode:'glimpse',adopt:true})),'all_filtered')
const old=pending(invoke({order:'pre',mode:'margin',batch:'BC',pick:'none'}))
assert.deepEqual(old.options,[true,false])
assert.throws(()=>g.resolveHuman(old,true,'model'),/uncommissioned_actor/)
assert.throws(()=>g.resolveHuman(old,'true','human'),/invalid_option/)
assert.throws(()=>g.resolveHuman({...old,rootId:null},true,'human'),/blocked_non_task_root/)
assert.throws(()=>g.resolveHuman({...old,overlayTier:'scratch'},true,'human'),/blocked_in_overlay/)
g.resolveHuman(old,true,'human')
assert.throws(()=>g.resolveHuman(old,false,'human'),/already_resolved/)
assert.deepEqual((value(e.pull('job')) as Proposal[]).map(p=>p.id),['B','C'])
const next=pending(invoke({order:'pre',mode:'margin',batch:'BC',pick:'none'}))
assert.throws(()=>g.resolveHuman(old,true,'human'),/stale_epoch/)
g.resolveHuman(next,false,'human')
assert.deepEqual((value(e.pull('job')) as Proposal[]).map(p=>p.id),['B'])
const post=pending(invoke({order:'post',mode:'margin',batch:'BC',pick:'human_pick'}))
g.resolveHuman(post,'C','human')
g.resolveHuman(pending(e.pull('job')),false,'human')
assert.equal(reason(e.pull('job')),'all_filtered')
const review=pending(invoke({order:'pre',mode:'margin',batch:'ABC',pick:'human_pick',adopt:true}))
g.resolveHuman(review,true,'human')
const pick=pending(e.pull('job'))
assert.deepEqual(pick.options,['B','C'])
g.resolveHuman(pick,'C','human')
assert(signed(value(e.pull('job'))))
const trusted=s.rev
g.stepHost()
assert.equal(s.rev,trusted+1)
assert.equal(value(e.evalSlot(ptr('stage','height'))),1350)
assert(!s.live.get('job')?.root?.active)
g.stepHost();assert.equal(s.rev,trusted+1)
const group=invoke({order:'pre',adopt:true})
assert(signed(value(group)))
s.write({stage:{slots:{offset:val(1)}}})
assert.equal(reason(g.stepHost().outcomes.job!),'cas_slot_conflict')
assert(s.live.get('job')!.root!.active)
s.write({stage:{slots:{offset:val(0)}}})
assert.equal(reason(g.stepHost().outcomes.job!),'cas_slot_conflict')
const t=pending(invoke({order:'pre',pick:'human_pick'}))
s.write(connections({...initial,order:'post',mode:'glimpse'}))
g.resolveHuman(t,'B','human')
assert.equal(choose(e.pull('job')).id,'B')
const frozen=s.rev
invoke({order:'post'})
assert.equal(choose(e.evalSlot(ptr('choose','out',{atRev:frozen,rootId:'job'}))).id,'B')
assert.equal(choose(invoke({order:'post',mode:'glimpse'})).id,'A')
const ov=e.put(ptr('controls','height'),1800,scratch(s.rev))
const reading=e.stabilize(ov)
assert.equal((value(reading.frame!) as {height:number}).height,1800)
assert.equal(choose(reading.job!).id,'A')
const pin=s.rev
s.write({stage:{slots:{height:val(1100)}}})
assert.equal((value(e.evalSlot(ptr('frame','out',{atRev:pin}),ov)) as {height:number}).height,1350)
const req=pending(invoke({pick:'human_pick'}))
s.write({'other:|':{root:{...task('other:|','partner',req.epoch),pinnedRev:req.pinnedRev??null}}})
const req2=pending(e.pull('other:|'))
g.resolveHuman(req,'A','human');g.resolveHuman(req2,'B','human')
assert.equal(choose(e.pull('job')).id,'A');assert.equal(choose(e.pull('other:|')).id,'B')
s.write({job:{root:null},'other:|':{root:null},frame:{root:null}})
e.counts.clear()
assert.deepEqual(e.stabilize(),{});assert.equal(e.counts.size,0)
const discovered=discover(s,{scope:'room',readonly:true,requireProduces:{role:'对照',schema:'sight-pair'}})
assert.equal(discovered[0]?.id,'pair')
const copied=cloneRecipe(s,'partner','room','two:')
s.write(copied)
assert.equal(reason(e.evalSlot(ptr('two:test'))),'unbound_external_ref')
assert.equal(reason(offer('bad',expr('nothing',{}))),'unknown_operator')
assert.equal(reason(offer('cycle',ref('cycle'))),'cycle_detected')
const forged=propose('x',{})
offer('fake',val({kind:'adopt_proposal',proposal:forged,__brand:'AdoptEnvelope'}))
assert.throws(()=>g.promoteProposal(forged,{rootId:'fake',epoch:1}),/uncommissioned/)
s.write({private:{contract:{disclose:'local_only'},slots:{out:val('hidden')}}})
for(const [units,code] of [
  [{a:{root:null}},/root_mutation/],[{frame:null},/rule_mutation/],
  [{private:null},/local_only_mutation/],[{x:{slots:{x:ref('private')}}},/local_only_reference/]
] as const)assert.throws(()=>g.promoteProposal(propose('v',units),{rootId:'fake',epoch:1}),code)
const hidden=pending(offer('blocked',expr('model_request',{input:ptr('private')})))
let sent=0
await assert.rejects(g.dispatchModel(hidden,async()=>++sent,()=>true),/local_only/)
assert.equal(sent,0)
const first=pending(offer('model',expr('model_request',{task:'question'})))
assert.throws(()=>g.resolveModel(first,{a:{kind:'adopt_proposal'}},()=>true),/forged/)
g.resolveModel(first,{kind:'clarify',question:'which?'},()=>true)
const clarification=pending(e.pull('model'))
assert.equal(clarification.subKey,'h0')
g.resolveHuman(clarification,'mine','human')
const second=pending(e.pull('model'))
assert.equal(second.subKey,'m1')
g.resolveModel(second,'answer',x=>x==='answer')
assert.equal(value(e.pull('model')),'answer')
const late=pending(offer('late',expr('model_request',{})))
s.write({late:{root:task('late','late',2)}})
assert.throws(()=>g.resolveModel(late,1,()=>true),/stale_epoch/)
s.write({cut:{slots:{out:expr('tuple',{x:ptr('eyes')})}},stage:{slots:{height:val(1600)}}})
e.evalSlot(ptr('cut'));e.counts.clear()
s.write({stage:{slots:{height:val(1400)}}});e.evalSlot(ptr('cut'))
assert.equal(e.counts.get('geom_occlusion'),1);assert(!e.counts.has('tuple'))
const image=new Uint8Array(65536),blob=s.blob(image,'image/png')
const example=pending(offer('context',expr('model_request',{content:ptr('eyes')})))
s.write(Object.fromEntries(Array.from({length:1000},(_,i)=>['art'+i,{slots:{image:val(blob)}}])))
assert.equal(s.blob(image,'image/png').$blob,blob.$blob)
assert.equal(s.db.prepare('SELECT count(*) n FROM blobs').get()?.n,1)
assert.equal(encode(example.payload),encode(pending(e.pull('context')).payload))
assert.equal(reason(offer('broken',expr('tuple',{q:ptr('late'),bad:ptr('bad')}))),'unknown_operator')
const foreign:Operator={get(_,ctx){return ctx.evalInOverlay({__brand:'SlotHandle',target:ptr('eyes')},forged)}}
const se=new Engine(s,{...operators,foreign})
s.write({hostile:{slots:{out:expr('foreign',{})}}})
assert.equal(reason(se.evalSlot(ptr('hostile'))),'invalid_handle')
// Different decisions on the same slot, with two independently pending borderline facts.
s.write(connections({...initial,mode:'margin'}))
const borderline=candidates('BC',s.rev)[1]!
const both=[borderline,{...borderline,id:'D'}]
const set=offer('multi',expr('filter',{items:both,check:ptr('test','out',{lazy:true})}))
const q1=pending(set),q2=pending(set,1)
assert.notEqual(q1.subKey,q2.subKey)
g.resolveHuman(q2,false,'human')
g.resolveHuman(q1,true,'human')
assert.deepEqual((value(e.pull('multi')) as Proposal[]).map(p=>p.id),['C'])
// Non-spatial materials and checks use identical higher-order operators.
const source='首周争取完成 70% 至 80%',draft=(id:string,claim:string)=>propose(id,{paper:{slots:{claim:val(claim)}}})
s.write({
  paper:{slots:{source:val(source),claim:val('')}},
  verify:{slots:{out:expr('text_claim_check',{source:ptr('paper','source'),claim:ptr('paper','claim',{live:true})})}},
  valid:{slots:{out:expr('filter',{check:ptr('verify','out',{lazy:true}),items:[draft('lost','完成 80%'),draft('kept',source)]})}},
  best:{slots:{out:expr('pick_first',{items:ptr('valid')})}}
})
assert.equal(choose(e.evalSlot(ptr('best'))).id,'kept')
const patch=propose('overwrite',{private:{slots:{out:val(42)}}})
assert.throws(()=>g.promoteProposal(patch,{rootId:'model',epoch:1}),/local_only/)
const oldClock=s.rev
assert.throws(()=>s.write({validTemp:{},invalidTemp:{slots:{out:val(Infinity)}}}),/non_finite/)
assert.equal(oldClock,s.rev);assert(!s.live.has('validTemp'))
const asModel=pending(offer('fabricated',expr('model_request',{})))
assert.throws(()=>g.resolveModel(asModel,{tier:'proposal',id:'x',baseRev:s.rev,units:{a:{id:'b'}}},()=>true),/invalid_proposal/)
const same=s.rev
const C=propose('shared',{common:{slots:{out:val(9)}}})
const proposalStep={slots:{out:expr('adopt_proposal',{item:C})}}
s.write({one:{...proposalStep,root:task('one')},two:{...proposalStep,root:task('two')}})
const simultaneous=g.stepHost().outcomes
assert.equal(reason(simultaneous.two!),'cas_slot_conflict')
assert(!s.live.get('one')!.root!.active&&s.live.get('two')!.root!.active)
assert.equal(s.rev,same+2)
const future=propose('X',{common:{slots:{out:val(1)}}})
assert.throws(()=>g.promoteProposal({...future,baseRev:s.rev+1},{actor:'human'}),/invalid_base_rev/)
const waitOut=e.evalSlot(ptr('late'))
assert.throws(()=>g.resolveHuman(pending(waitOut),true,'human'),/blocked_non_task_root/)
const branches=offer('pending3',expr('tuple',{a:ptr('late'),b:ptr('context'),c:ptr('fabricated')}))
assert(branches.tag==='pending'&&branches.requests.length===3)
const ev=new Engine(s,{...operators,peek:{get:()=>({tag:'pending',kind:'model'})}})
s.write({lazy:{root:task('lazy'),slots:{out:expr('peek',{p:ptr('private','out',{lazy:true})})}}})
await assert.rejects(new Gate(s,ev).dispatchModel(pending(ev.pull('lazy')),async()=>++sent,()=>true),/local_only/)
assert.equal(sent,0)
const ext:Operator={get(_,ctx){
  const receipt=ctx.lookupReceipt('payload')
  return receipt?{tag:'ready',value:receipt.state}:{tag:'pending',kind:'external',payloadDigest:'payload'}
}}
const ex=new Engine(s,{ext}),gate=new Gate(s,ex)
s.write({mail:{root:task('mail'),slots:{out:expr('ext',{})}}})
await gate.releaseExternal(pending(ex.pull('mail')),{actor:'human',rootId:'mail',epoch:1,payloadDigest:'payload'},async()=>{throw Error('offline')})
assert.equal(value(ex.pull('mail')),'unknown')
s.close()
verifyCutoff()
verifySharedInput()
await verifyIdentity(':memory:')
console.log('Kernel, gate, operators, 1k inactive objects passed in',Math.round(performance.now()-start),'ms')
