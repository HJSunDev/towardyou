import assert from 'node:assert/strict'
import {Engine,Gate,signed,encode,digest,ready,key,type Outcome} from '@towardyou/kernel'
import {SQLite} from '@towardyou/kernel/sqlite'
import {operators,ptr,val,expr} from '@towardyou/ops-std'
import {studio,connections,initial,startTask} from '@towardyou/bootstrap'

export function verifyCutoff(){
  const s=new SQLite(),e=new Engine(s,operators),g=new Gate(s,e)
  s.write(studio())
  const begin=(epoch:number,mode:'hide'|'margin',adopt=false)=>{
    const batch=mode==='hide'?'AB':'BC'
    s.write(connections({...initial,batch,order:'pre',mode,adopt}))
    s.write(startTask(epoch,s.rev,batch))
  }
  const pending=(out:Outcome)=>{assert(out.tag==='pending');return out.requests[0]!}
  const noWork=()=>{
    const initial=encode(e.stabilize())
    e.counts.clear()
    s.write({['ornament'+s.rev]:{slots:{art:val('new')}}})
    assert.equal(encode(e.stabilize()),initial)
    assert.deepEqual([...e.counts],[])
  }
  begin(1,'hide')
  noWork()
  const frozen=s.rev
  s.write({old:{root:{active:true,kind:'view',target:ptr('partner','out',{atRev:frozen,rootId:'job'})}}})
  const image=encode(e.pull('old'))
  noWork()
  for(const [name,x] of [['cameraX',-1600],['offset',-200],['eyeX',2000]] as const){
    const old=s.live.get('stage')!.slots[name]!
    e.counts.clear()
    s.write({stage:{slots:{[name]:val(x)}}})
    assert.equal(e.pull('job').tag,'conflict')
    assert(e.counts.has('filter')&&e.counts.has('geom_occlusion'))
    e.counts.clear()
    assert.equal(encode(e.pull('old')),image)
    assert.equal(e.counts.size,0)
    s.write({stage:{slots:{[name]:old}}})
    assert.equal(e.pull('job').tag,'ready')
    noWork()
  }
  // Live rule changes must invalidate an unpinned root, never the running pinned one.
  s.write({live:{root:{kind:'view',active:true,target:ptr('partner')}}})
  const first=encode(e.pull('live'))
  const pinned=encode(e.pull('job'))
  s.write(connections({...initial,order:'pre',mode:'glimpse'}))
  assert.notEqual(encode(e.pull('live')),first)
  assert.equal(encode(e.pull('job')),pinned)
  noWork()
  s.write({live:{root:null}})
  begin(2,'margin')
  const q=pending(e.pull('job'))
  s.write({unanswered:{root:{active:true,kind:'view',target:ptr('partner','out',{atRev:s.rev,rootId:'job'})}}})
  noWork()
  g.resolveHuman(q,false,'human')
  e.counts.clear()
  assert.equal(e.pull('job').tag,'ready')
  assert.equal(e.counts.get('filter'),1)
  assert.equal(e.pull('unanswered').tag,'pending')
  assert.equal(e.counts.get('filter'),1)
  noWork()
  begin(3,'hide',true)
  const target=e.pull('job')
  assert(target.tag==='ready'&&signed(target.value))
  e.counts.clear()
  assert.equal(g.promoteProposal(target.value.proposal,{rootId:'job',epoch:3}).tag,'ready')
  assert.equal(e.counts.get('filter'),1)
  assert.equal(e.counts.get('visibility_check'),2)
  // A nested decision has no eager edge. Its absence at first read is a dependency too.
  const nested=new Engine(s,{...operators,probe:{get(_,ctx){
    return ctx.lookupResolution('human')??{tag:'ready',value:false}
  }}})
  const test=ptr('probe','out',{lazy:true})
  const binding=expr('probe',{})
  s.write({probe:{slots:{out:binding}},nested:{root:{kind:'task',target:ptr('nested'),active:true,epoch:1},
    slots:{out:expr('filter',{items:[{tier:'proposal',id:'X',baseRev:s.rev,units:{}}],check:test})}}})
  assert.equal(nested.pull('nested').tag,'conflict')
  s.write({},{callKey:key('nested',1,'probe','out',digest([binding,[]]),null),actor:'human',outcome:ready(true),rev:s.rev+1})
  assert.equal(nested.pull('nested').tag,'ready')
  s.close()
}
