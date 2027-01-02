import {workspace} from './workspace.ts'
import {verifyIdentity} from './identity.ts'
import assert from 'node:assert/strict'
import {Studio} from '../host/studio.ts'
import {digest,encode,key,Gate,Engine} from '@towardyou/kernel'
import {SQLite} from '@towardyou/kernel/sqlite'
import {val,ptr,expr,operators} from '@towardyou/ops-std'
const {dir,finish}=workspace('recovery')
const db=dir+'/stage.sqlite'
let studio=new Studio(db)
const run=(cmd:Record<string,unknown>)=>studio.act({...cmd,rev:studio.store.rev})
run({action:'wire',wiring:{...studio.snapshot().wiring,order:'pre',mode:'margin',batch:'BC',pick:'human_pick'}})
const init=run({action:'run'})
assert(init.outcome?.tag==='pending')
const oldQuestion=init.outcome.requests[0]!
const decide=run({action:'answer',request:oldQuestion,answer:true})
assert(decide.outcome?.tag==='pending')
const expected=run({action:'answer',request:decide.outcome.requests[0],answer:'C'})
assert.equal(expected.outcome?.tag,'ready')
const rev=expected.rev
studio.store.close()
studio=new Studio(db)
assert.equal(encode(studio.snapshot()),encode(expected))
assert.throws(()=>studio.act({action:'restore',rev:rev-1}),/stale_view/)
run({action:'move',field:'offset',value:20})
assert.throws(()=>run({action:'apply'}),/cas_slot_conflict/)
assert.equal(studio.snapshot().actual.offset,20)
const s=studio.store
const modelRoot={kind:'task',target:ptr('engine'),active:true,epoch:1} as const
s.write({engine:{root:modelRoot,slots:{out:expr('model_request',{prompt:'fixed'})}}})
const result=studio.engine.pull('engine')
assert(result.tag==='pending')
const ask=result.requests[0]!
studio.gate.resolveModel(ask,{answer:'local-only-fixture'},()=>true)
const intentKey=key('sender',1,'action','out',digest('record'))
s.write({},{intentKey,state:'in_flight',detail:'',rev:s.rev+1})
const prior=s.rev
s.close()
const restart=new SQLite(db)
const e=new Engine(restart,operators)
const gate=new Gate(restart,e)
assert.equal(restart.receipt(intentKey)?.state,'unknown')
assert.equal(restart.receipt(intentKey,prior)?.state,'in_flight')
assert.equal(e.pull('engine').tag,'ready')
let calls=0
await assert.rejects(gate.dispatchModel(ask,async()=>++calls,()=>true),/already_resolved/)
assert.equal(calls,0)
const history=e.evalSlot(ptr('choose','out',{atRev:rev,rootId:'job'}))
assert(history.tag==='ready'&&expected.outcome.tag==='ready')
assert.equal(encode(history.value),encode(expected.outcome.value))
restart.write({retired:{slots:{v:val(42)}}})
restart.write({retired:null})
assert.throws(()=>restart.write({retired:{}}),/reused_id/)
restart.close()
await verifyIdentity(dir+'/identity.sqlite')

// A single necessary failure must suppress every human override, including the margin variant.
for(const [offset,batch,mode] of [
  [-200,'BC','hide'],[-200,'BC','margin'],[-900,'AB','hide'],[900,'AB','hide'],
  [-900,'AB','margin'],[900,'AB','margin'],[0,'BC','glimpse']
] as const){
  const path=dir+'/reject-'+offset+mode+'.sqlite'
  studio=new Studio(path)
  const before=run({action:'move',field:'offset',value:offset})
  run({action:'wire',wiring:{order:'pre',batch,mode,pick:'pick_first',adopt:true}})
  const failed=run({action:'run'})
  assert(failed.outcome?.tag==='conflict'&&failed.outcome.reason==='all_filtered')
  assert(failed.checked.length===2&&failed.checked.every(t=>t.value===false))
  assert.throws(()=>run({action:'answer',request:oldQuestion,answer:true}),/stale_view/)
  assert.equal(studio.store.db.prepare('select count(*) n from resolutions').get()?.n,0)
  studio.store.close()
  studio=new Studio(path)
  assert.deepEqual(studio.snapshot(true).actual,before.actual)
  assert.equal(studio.snapshot().adopted,null)
  studio.store.close()
}
// An authentic pending question can become invalid within its own epoch.
studio=new Studio(dir+'/late.sqlite')
run({action:'wire',wiring:{order:'pre',batch:'BC',mode:'margin',pick:'pick_first',adopt:true}})
const open=run({action:'run'})
assert(open.outcome?.tag==='pending')
const late=open.outcome.requests[0]!
const blocked=run({action:'move',field:'offset',value:-200})
assert.equal(blocked.epoch,open.epoch)
assert(blocked.outcome?.tag==='conflict'&&blocked.outcome.reason==='all_filtered')
assert.throws(()=>studio.gate.resolveHuman(late,true,'human'),/task_in_conflict/)
assert.equal(studio.snapshot().adopted,null)
studio.store.close()
for(const adopt of [true,false]){
  const path=dir+'/adoption-'+adopt+'.sqlite'
  studio=new Studio(path)
  run({action:'wire',wiring:{...studio.snapshot().wiring,order:'pre',adopt}})
  const result=run({action:'run'})
  const saved=adopt?result:run({action:'apply'})
  assert.equal(saved.edition,'B')
  assert.deepEqual(saved.checked.map(t=>[t.id,t.value]),[['A',false],['B',true]])
  const proof=saved.adopted!
  assert.equal(proof.views.A!.pair.back.visible,.3)
  assert.equal(proof.views.B!.pair.back.visible,0)
  assert.equal(proof.method.adopt,adopt)
  assert.equal(proof.atRev,saved.rev-1)
  assert.deepEqual(studio.snapshot().checked,saved.checked)
  studio.store.close()
  studio=new Studio(path)
  assert.deepEqual(studio.snapshot().adopted,proof)
  assert.deepEqual(studio.snapshot(true).checked,saved.checked)
  run({action:'wire',wiring:{...saved.wiring,mode:'glimpse',batch:'BC'}})
  const changed=run({action:'move',field:'offset',value:900})
  assert.equal(changed.actual.pair.back.visible,1)
  assert.deepEqual(changed.adopted,proof)
  studio.store.close()
  studio=new Studio(path)
  assert.deepEqual(studio.snapshot(true).adopted,proof)
  assert.equal(studio.snapshot().rev,changed.rev)
  studio.store.close()
}
finish()
console.log('Disk restore, snapshot, interruption and replay passed')
