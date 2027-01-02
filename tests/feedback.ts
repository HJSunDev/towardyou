import {chromium} from 'playwright-core'
import {appendFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {workspace} from './workspace.ts'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {SQLite} from '@towardyou/kernel/sqlite'
import {studio} from '@towardyou/bootstrap'
import {val} from '@towardyou/ops-std'
const {dir,finish}=workspace('hot'),file=dir+'/test.sqlite'
process.env.TEMP=process.env.TMP=dir
const url='http://127.0.0.1:4439'
const b=await chromium.launch({headless:true,channel:'chrome',args:['--ignore-gpu-blocklist','--enable-unsafe-swiftshader']})
const page=await b.newPage({viewport:{width:1366,height:768}})
page.setDefaultTimeout(12000)
page.on('pageerror',error=>console.error(error))
const series:unknown[]=[]
async function measure(dev:boolean,n:number){
  const db=new SQLite(file)
  if(!db.rev)db.write(studio())
  const count=db.live.size
  const units=Object.fromEntries(Array.from({length:n},(_,i)=>['art'+i,{parentId:'room',slots:{pos:val(i)}}]).filter(([id])=>!db.live.has(String(id))))
  if(Object.keys(units).length)db.write(units)
  db.close()
  const start=performance.now()
  const child=spawn(process.execPath,['host/main.ts',...dev?['--dev']:[]],{windowsHide:true,env:{...process.env,TY_DB:file,TY_PORT:'4439'}})
  child.stderr.pipe(process.stderr)
  try{
    await Promise.race([new Promise<void>(done=>child.stdout!.on('data',chunk=>{if(String(chunk).includes(url))done()})),once(child,'exit').then(()=>{throw Error('host stopped')})])
    const listen=performance.now()-start
    await page.goto(url)
    await page.waitForFunction(()=>!!document.querySelector('#world[data-digest]'))
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const boot=Math.round(performance.now()-start)
    const report={dev,n,priorSize:count,host:Math.round(listen),boot}
    if(dev){
      const css='tests/measure-'+process.pid+'.css'
      const style=(i:number)=>':root { --probe: '+i+'; }'
      writeFileSync(css,style(0))
      try{
        await page.evaluate(async name=>{await import('/'+name)},css)
        await page.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--probe').trim()==='0')
        await page.waitForTimeout(350)
        const hmr=[]
        for(let i=1;i<=3;i++){
          // Do not merge successive saves into one watcher notification.
          await page.waitForTimeout(500)
          const t=performance.now()
          writeFileSync(css,style(i))
          await page.waitForFunction(i=>getComputedStyle(document.documentElement).getPropertyValue('--probe').trim()===String(i),i)
          hmr.push(Math.round(performance.now()-t))
          console.log('hot save',i,hmr.at(-1))
        }
        series.push({...report,hmr})
      }finally{unlinkSync(css)}
    }else{
      const stats=await page.evaluate(async()=>{
        const input=document.querySelector<HTMLInputElement>('#height')!
        let prev=0
        const times:number[]=[],delay:number[]=[]
        for(let i=0;i<145;i++){
          const t=await new Promise<number>(r=>requestAnimationFrame(r))
          if(i>=25)times.push(t-prev)
          prev=t
          const start=performance.now()
          input.value=String(1400+(i%30)*10)
          input.dispatchEvent(new Event('input'))
          if(i>=25)requestAnimationFrame(()=>delay.push(performance.now()-start))
        }
        await new Promise(r=>requestAnimationFrame(r))
        const p95=(xs:number[])=>+xs.sort((a,b)=>a-b)[113]!.toFixed(2)
        return {fps:+(120000/times.reduce((a,b)=>a+b)).toFixed(2),p95:p95(times),latency:p95(delay)}
      })
      const model=await page.evaluate(async()=>await (await fetch('/api/studio')).json())
      assert.equal(model.units.length,6)
      series.push({...report,visibleUnits:model.units.length,...stats})
    }
  }finally{
    await page.goto('about:blank')
    if(child.exitCode===null&&child.signalCode===null){
      child.kill()
      await once(child,'exit')
    }
  }
}
try{
  if(!process.argv.includes('--hmr'))for(const n of [1,10,100,1000])await measure(false,n)
  page.on('console',m=>console.log(m.text().slice(0,150)))
  await measure(true,1000)
  console.log(series)
  appendFileSync('.cache/feedback.jsonl',JSON.stringify({time:new Date().toISOString(),series})+'\n')
}finally{await b.close()}
finish()
