import assert from 'node:assert/strict'
import {Engine,Trace,type Operator,type UnitPatch} from '@towardyou/kernel'
import {SQLite} from '@towardyou/kernel/sqlite'
import {expr,operators,ptr,ref,scratch,val} from '@towardyou/ops-std'

// Two nodes per level. Only one of the final pair is reachable.
function graph(shared:boolean){
  const depth=8, size=2*depth+1
  const units:Record<string,UnitPatch>={}
  for(let i=0;i<=depth;i++){
    for(const side of ['a','b']){
      const here=ptr(side+(i-1)),other=ptr((side==='a'?'b':'a')+(i-1))
      const items=shared||i===depth?[here,other]:[here]
      units[side+i]={slots:{out:i===0?val(side==='b'):expr('pick_first',{items})}}
    }
  }
  const s=new SQLite(),e=new Engine(s,operators)
  const top='a'+depth
  const candidate={tier:'proposal',baseRev:0,id:'p',units:{a0:{slots:{out:val(true)}}}}
  const output=expr('filter',{items:[candidate],check:ptr(top,'out',{live:true,lazy:true})})
  s.write({...units,job:{root:{kind:'task',active:true,target:ptr(top)}}})
  const direct=e.pull('job')
  assert(direct.tag==='ready'&&direct.value===false)
  assert.equal(e.counts.get('pick_first'),size-2)
  assert.equal(direct.provenance.length,size)
  assert.equal(new Set(direct.provenance.map(p=>p.$ref)).size,size)

  s.write({job:{root:{kind:'task',active:true,target:ptr('job'),epoch:1},slots:{out:output}}})
  const filtered=e.pull('job')
  assert.equal(filtered.tag,'ready')
  const deps=[...e.cache.values()].flatMap(c=>c.deps)
  assert.equal(deps.length,size)
  assert.deepEqual(new Set(deps.map(d=>d.id)),new Set(direct.provenance.map(p=>p.$ref)))
  const trace=new Trace()
  assert.deepEqual(e.pull('job',null,trace),filtered)
  assert.equal(trace.checks[0]!.out.provenance.length,size)

  s.write({art:{slots:{out:val('unrelated')}}})
  const get=s.live.get.bind(s.live)
  let reads=0
  s.live.get=id=>{reads++;return get(id)}
  e.counts.clear()
  assert.deepEqual(e.pull('job'),filtered)
  assert.equal(e.counts.size,0)
  assert(reads<=size+4,`${reads} reads for ${size} unique slots`)
  s.close()
}

function aliases(){
  const s=new SQLite(),e=new Engine(s,operators)
  const candidate={tier:'proposal',id:'edit',baseRev:0,units:{alias:{slots:{out:val(true)}}}}
  const check=ptr('alias','out',{lazy:true,live:true})
  const slots={out:expr('filter',{items:[candidate],check})}
  const target=ptr('select')
  s.write({
    source:{slots:{out:val(false)}},alias:{slots:{out:ref('source')}},select:{slots},
    view:{root:{kind:'view',target,active:true}},watch:{root:{kind:'watch',target,active:true}},
    task:{root:{kind:'task',target,active:true}},pin:{root:{kind:'task',target,active:true,pinnedRev:1}}
  })
  const ids=[...s.roots]
  s.write({past:{root:{kind:'view',target:ptr('select','out',{atRev:1,rootId:'pin'}),active:true}}})
  function expectAll(pass:boolean){
    const cold=new Engine(s,operators)
    for(const id of ids){
      const hot=e.pull(id)
      if(pass)assert.equal(hot.tag,'ready')
      else assert(hot.tag==='conflict'&&hot.reason==='all_filtered',id)
      assert.deepEqual(hot,cold.pull(id))
      assert.deepEqual(hot,e.pull(id,null,new Trace()))
    }
    e.counts.clear()
    assert.equal(e.pull('past').tag,'ready')
    assert.equal(e.counts.size,0)
  }
  e.stabilize()
  expectAll(true)
  const deny=expr('pick_first',{items:[false]})
  s.write({source:{slots:{out:deny}}})
  expectAll(false)
  s.write({source:{slots:{out:ref('tail')}},tail:{slots:{out:val(false)}}})
  expectAll(true)
  s.write({tail:{slots:{out:deny}}})
  expectAll(false)
  // Freeze just the rule-chain suffix. A change to the live tail is irrelevant.
  s.write({source:{slots:{out:{kind:'ref',ref:ptr('tail','out',{atRev:s.rev})}}}})
  expectAll(false)
  s.write({tail:{slots:{out:val(false)}}})
  e.counts.clear()
  e.stabilize()
  assert.equal(e.counts.size,0)
  expectAll(false)
  s.close()
}

function mixedEdges(){
  const s=new SQLite()
  const drive:Operator={get:({x})=>({tag:'ready',value:x}),put:(_,__,value)=>[{ref:ptr('x'),value}]}
  const e=new Engine(s,{...operators,drive})
  const frozen=ptr('x','out',{atRev:1})
  const via=ptr('x','out',{live:true})
  s.write({x:{slots:{out:val(1)}},mixed:{slots:{out:expr('tuple',{items:[ptr('x'),via,frozen,ptr('x')]})}},
    drive:{slots:{out:expr('drive',{x:ptr('mixed')})}}})
  s.write({x:{slots:{out:val(2)}}})
  const live=e.evalSlot(ptr('mixed'))
  assert(live.tag==='ready')
  assert.deepEqual(live.value,{items:[2,2,1,2]})
  // All three forms now land at one memo address, but all three edges still matter.
  const past=e.evalSlot(ptr('mixed','out',{atRev:1}))
  assert.deepEqual(past.provenance.slice(1),[ptr('x'),via,frozen])
  assert.throws(()=>e.put(ptr('drive'),3,scratch(s.rev)),/readonly_or_missing/)
  s.close()
}

// Same candidate ID, different patches. Two filters share the same memo nodes,
// but either cached filter must still be correct when pulled alone later.
function sharedProbes(){
  const s=new SQLite(),e=new Engine(s,operators)
  const candidate=(v:boolean)=>({tier:'proposal',baseRev:0,id:'same',units:{alias:{slots:{out:val(v)}}}})
  const yes=candidate(true),no=candidate(false)
  const check=ptr('alias','out',{lazy:true,live:true})
  const out=expr('filter',{items:[yes,no],check})
  s.write({
    alias:{slots:{out:ref('base')}},base:{slots:{out:val(false)}},
    left:{slots:{out}},right:{slots:{out}},
    pair:{slots:{out:expr('tuple',{left:ptr('left'),right:ptr('right')})}}
  })
  const pair=e.evalSlot(ptr('pair'))
  assert(pair.tag==='ready')
  assert.deepEqual(pair.value,{left:[yes],right:[yes]})
  for(const entry of e.cache.values()){
    if(entry.findings.length)assert.deepEqual(entry.deps.map(d=>d.id).sort(),['alias','base'])
  }
  s.write({base:{slots:{out:expr('pick_first',{items:[false]})}}})
  for(const id of ['right','left']){
    const result=e.evalSlot(ptr(id))
    assert(result.tag==='conflict'&&result.reason==='all_filtered')
  }
  s.close()
}

export function verifySharedInput(){
  graph(false)
  graph(true)
  aliases()
  mixedEdges()
  sharedProbes()
}
