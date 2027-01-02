import {spawnSync} from 'node:child_process'
import {appendFileSync,statSync} from 'node:fs'
import {workspace} from './workspace.ts'
import assert from 'node:assert/strict'
import {SQLite} from '@towardyou/kernel/sqlite'
import {Engine,encode} from '@towardyou/kernel'
import {scratch,expr,ptr,val,operators} from '@towardyou/ops-std'
import {studio} from '@towardyou/bootstrap'
import {cpus} from 'node:os'
const {dir:base,finish}=workspace('cost')
function testGrowth(unique:boolean){
  const path=base+'/'+(unique?'unique':'repeat')+'.sqlite'
  const s=new SQLite(path),e=new Engine(s,operators)
  s.write({...studio(),ask:{root:{kind:'task',target:ptr('ask'),active:true},slots:{out:expr('model_request',{pair:ptr('pair')})}}})
  const prompt=()=>{
    const o=e.pull('ask')
    assert(o.tag==='pending')
    return Buffer.byteLength(encode(o.requests[0]?.payload))
  }
  const disk=()=>{s.db.exec('pragma wal_checkpoint(TRUNCATE)');return statSync(path).size}
  const origin=disk(),input=prompt()
  const rows=[]
  let prev=0
  for(const n of [1,10,100,1000]){
    const bytes=new Uint8Array(65536),name=s.blob(bytes,'application/octet-stream')
    const units=Object.fromEntries(Array.from({length:n-prev},(_,j)=>{
      const i=prev+j
      if(unique)new DataView(bytes.buffer).setUint32(0,i)
      return ['image-'+i,{parentId:'room',slots:{file:val(unique?s.blob(bytes,name.mime):name),x:val(i)}}]
    }))
    s.write(units)
    const size=disk()
    const elapse:number[]=[]
    for(let i=0;i<330;i++){
      const t=performance.now()
      const ov=e.put(ptr('controls','height'),1200+(i%60)*10,scratch(s.rev))
      e.pull('frame',ov)
      if(i>=30)elapse.push(performance.now()-t)
    }
    const blobs=s.db.prepare('select count(*) n from blobs').get()?.n
    const extra=prompt()-input
    assert.equal(extra,0);assert.equal(blobs,unique?n:1)
    rows.push({n,diskBytes:size-origin,blobs,extra,heapMB:Math.round(process.memoryUsage().heapUsed/1048576),
      cpuP95:+elapse.sort((a,b)=>a-b)[284]!.toFixed(3)})
    prev=n
  }
  s.close();return rows
}
function step(path:string,...args:string[]){
  const start=performance.now()
  const res=spawnSync(process.execPath,[path,...args],{stdio:'inherit',windowsHide:true})
  if(res.status!==0)throw Error(path+' failed')
  return Math.round(performance.now()-start)
}
const repeat=(fn:()=>number)=>[fn(),fn(),fn()]
const report={time:new Date().toISOString(),cpu:cpus()[0]?.model,node:process.version,
  static:repeat(()=>step('scripts/boundaries.ts')),
  typecheck:repeat(()=>step('node_modules/typescript/bin/tsc','--noEmit')),
  regression:repeat(()=>step('tests/regress.ts')),
  disk:repeat(()=>step('tests/storage.ts')),
  build:repeat(()=>step('node_modules/vite/bin/vite.js','build','--logLevel','error')),
  repeated:testGrowth(false),distinct:testGrowth(true),onlineModel:null}
console.log(report)
assert(Math.max(...report.regression)<1000)
appendFileSync('.cache/baseline.jsonl',JSON.stringify(report)+'\n')
finish()
