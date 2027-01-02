import {strict as assert} from 'node:assert'
import {Engine,Gate,takeSnapshot,type Operator,type Outcome} from '@towardyou/kernel'
import {SQLite} from '@towardyou/kernel/sqlite'
import {expr,operators,ptr} from '@towardyou/ops-std'

// Same units, same payloads, separate owners and rounds. Run in memory and on disk.
export async function verifyIdentity(path:string){
  const external:Operator={get:(_,ctx)=>{
    const r=ctx.lookupReceipt('shared')
    return r?{tag:'ready',value:r.state}:{tag:'pending',kind:'external',payloadDigest:'shared'}
  }}
  const mirror:Operator={get:({target},ctx)=>{
    const receipt=ctx.lookupReceipt('shared',target as import('@towardyou/kernel').SlotHandle)
    return {tag:'ready',value:receipt?.state??'no receipt'}
  }}
  const ops={...operators,external,mirror}
  const s=new SQLite(path),e=new Engine(s,ops),g=new Gate(s,e)
  const root=(target:string,epoch=1)=>({root:{kind:'task',target:ptr(target),active:true,epoch}} as const)
  const ids=['left:job|','right|job:']
  const [a,b]=ids as [string,string]
  const answer=(out:Outcome)=>{
    assert(out.tag==='pending')
    return out.requests[0]!
  }
  s.write({select:{slots:{out:expr('human_pick',{items:['A','B']})}},
    post:{slots:{out:expr('external',{})}},[a]:root('select'),[b]:root('select')})
  const unanswered=s.rev
  g.resolveHuman(answer(e.pull(a)),'A','human')
  const justA=s.rev
  const read=(engine:Engine,target:string,rootId:string,atRev:number)=>engine.evalSlot(ptr(target,'out',{rootId,atRev}))
  assert.equal(e.pull(b).tag,'pending')
  assert.equal(read(e,'select',b,justA).tag,'pending')
  assert.throws(()=>takeSnapshot(e,ptr('select'),'val',{rootId:b}),/snapshot_not_ready/)
  g.resolveHuman(answer(e.pull(b)),'B','human')
  const both=s.rev
  s.write({[a]:root('select',2)})
  const second=s.rev
  assert.equal(e.pull(a).tag,'pending')
  assert.equal(read(e,'select',a,second).tag,'pending')
  assert.equal(read(e,'select',a,unanswered).tag,'pending')
  g.resolveHuman(answer(e.pull(a)),'B','human')
  const decided=s.rev
  s.write({[a]:root('post',3),[b]:root('post',3)})
  const pre=s.rev
  await g.releaseExternal(answer(e.pull(a)),{actor:'human',rootId:a,epoch:3,payloadDigest:'shared'},async()=>'done')
  const sent=s.rev
  assert.equal(e.pull(b).tag,'pending')
  assert.equal(read(e,'post',b,sent).tag,'pending')
  s.write({[a]:root('post',4)})
  const again=s.rev
  assert.equal(e.pull(a).tag,'pending')
  const mirrorBinding=(rootId:string,atRev:number)=>expr('mirror',{target:ptr('post','out',{lazy:true,rootId,atRev})})
  s.write({history:{slots:{left:mirrorBinding(a,sent),right:mirrorBinding(b,sent),next:mirrorBinding(a,again)}}})
  const verify=(engine:Engine)=>{
    for(const name of ['left','right','next']){
      const result=engine.evalSlot(ptr('history',name))
      assert(result.tag==='ready'&&result.value===(name==='left'?'confirmed':'no receipt'))
    }
    for(const [rev,left,right] of [[unanswered,null,null],[justA,'A',null],[both,'A','B'],[second,null,'B'],[decided,'B','B']] as const){
      for(const [owner,v] of [[a,left],[b,right]] as const){
        const o=read(engine,'select',owner,rev)
        if(v===null)assert.equal(o.tag,'pending')
        else {assert(o.tag==='ready');assert.equal(o.value,v)}
      }
    }
    for(const rev of [pre,sent,again])for(const id of ids){
      const r=read(engine,'post',id,rev)
      if(rev===sent&&id===a){assert(r.tag==='ready');assert.equal(r.value,'confirmed')}
      else assert.equal(r.tag,'pending')
    }
    assert.equal(engine.evalSlot(ptr('select','out',{atRev:both})).tag,'pending')
    assert.equal(engine.evalSlot(ptr('post','out',{atRev:sent})).tag,'pending')
  }
  verify(e)
  s.close()
  if(path!==':memory:'){
    const reopened=new SQLite(path)
    verify(new Engine(reopened,ops))
    reopened.close()
  }
}
