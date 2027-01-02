import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {appendFileSync} from 'node:fs'
import {workspace} from './workspace.ts'
import assert from 'node:assert/strict'
import {databaseCounts} from './counts.ts'
const {dir,finish}=workspace('browser'),db=dir+'/studio.sqlite'
process.env.TEMP=process.env.TMP=dir
const port=process.env.TEST_PORT??'4438',url='http://127.0.0.1:'+port
async function start(){
  const proc=spawn(process.execPath,['host/main.ts'],{windowsHide:true,env:{...process.env,TY_DB:db,TY_PORT:port}})
  proc.stderr.pipe(process.stderr)
  await Promise.race([new Promise<void>(done=>proc.stdout!.on('data',chunk=>{if(String(chunk).includes(url))done()})),once(proc,'exit').then(()=>{throw Error('host stopped')})])
  return proc
}
let host=await start()
const chrome=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']}).catch(e=>{host.kill();throw e})
const page=await chrome.newPage({viewport:{width:1366,height:768}})
page.setDefaultTimeout(5000)
const errors:string[]=[]
page.on('pageerror',e=>errors.push(e.message))
const text=(s:string)=>page.locator(s).innerText()
const shot=async (name:string)=>{await page.screenshot({path:dir+'/'+name+'.png',fullPage:true})}
async function stopHost(){
  if(host.exitCode===null&&host.signalCode===null){
    const exit=once(host,'exit')
    host.kill();await exit
  }
}
const wait=async (s:string)=>{await page.locator('#response').getByText(s,{exact:false}).first().waitFor()}
const idle=()=>page.waitForSelector('#app:not([aria-busy])')
async function click(s:string){await page.locator(s).click();await idle()}
async function choose(s:string,k:string){await page.selectOption(s,k);await idle()}
async function open(){await page.goto(url);await page.waitForSelector('#run:not(:empty)')}
try{
  const before=performance.now()
  await open()
  console.log('first controls ms',Math.round(performance.now()-before))
  const reopen=async()=>{
    await page.goto('about:blank')
    await stopHost()
    host=await start()
    await open()
  }
  const setMeasure=async(name:string,x:number)=>{
    await page.locator('#'+name).evaluate((el,value)=>{
      const input=el as HTMLInputElement
      input.value=String(value)
      for(const kind of ['input','change'])input.dispatchEvent(new Event(kind))
    },x)
    await idle()
  }
  const proof=async()=>{
    await wait('回看 A · 未过')
    await wait('回看 B · 通过')
    await click('.evidence [data-preview=A]')
    assert.match(await text('#peek'),/采用时/)
    assert.equal(await text('#back'),'30%')
    assert(await page.locator('#offset').isDisabled())
    await click('#leave')
  }
  const parity=async()=>{
    const digest=await page.locator('#world').getAttribute('data-digest')
    const expected=await fetch(url+'/api/studio').then(r=>r.json()) as {frameDigest:string}
    assert.equal(digest,expected.frameDigest)
  }
  await parity()
  await shot('studio')
  const box=(await page.locator('#handle').boundingBox())!
  const a=databaseCounts(db)
  await page.mouse.move(box.x+25,box.y+12);await page.mouse.down()
  await page.mouse.move(box.x+25,box.y+56,{steps:8})
  assert.deepEqual(databaseCounts(db),a)
  assert.notEqual(await text('#o-height'),'1.6 m')
  await page.mouse.up();await idle()
  assert.equal(databaseCounts(db).rev,a.rev+1)
  await click('#restore')
  for(const [height,ratio] of [[1349,'1%'],[1350,'贴边'],[1320,'30%'],[1600,'0%']] as const){
    await setMeasure('height',height);await parity();assert((await text('#back')).includes(ratio))
  }
  await click('[data-preview=A]')
  await click('.views [data-cam=back]')
  await shot('reverse')
  await click('#flip')
  await shot('front')
  await page.keyboard.press('Escape')
  await click('#give');await click('#swap');await click('#run');await wait('请调整')
  assert.match(await text('.evidence'),/A/)
  await click('#stop');await click('#swap');await click('#run');await wait('推荐 B')
  assert.equal(await text('#o-height'),'1.6 m')
  await click('#candidates [data-preview=A]')
  assert.match(await text('#peek'),/试看 A/)
  assert.equal(await text('.answers button:last-child'),'采用推荐的 B 版')
  await click('.answers button:last-child');await wait('已采用 B')
  assert.equal(await text('#o-letter'),'0.8 m')
  await proof();await page.reload();await proof()
  await setMeasure('offset',900)
  await reopen();await proof()
  assert.equal(await text('#back'),'100% · 贴边')
  await click('#restore');await choose('#batch','BC');await choose('#pick','human_pick')
  await click('#run');await wait('请挑选')
  assert.match(await text('.answers'),/选 B.*选 C/s)
  await click('#stop');await choose('#mode','margin')
  await click('#run');await wait('请复核')
  await choose('#mode','glimpse')
  await reopen();await wait('请复核')
  assert.match(await text('#consequence'),/本单锁定.*她完全看不见，贴边另问/)
  assert.equal(await page.locator('#mode').inputValue(),'glimpse')
  await click('.answers button:first-child');await shot('unknown')
  await click('.answers button:nth-child(2)')
  await wait('请挑选')
  assert.match(await text('.answers'),/选 B.*选 C/s)
  await reopen();await wait('请挑选')
  await click('.answers button:last-child');await wait('推荐 C')
  assert.equal(await text('#o-height'),'1.6 m')
  await click('#stop');await choose('#mode','margin');await click('#adopt');await click('#run');await wait('请复核')
  await click('.answers button:last-child');await wait('请挑选')
  assert.equal((await page.locator('.answers button').count()),1)
  await click('.answers button');await wait('已采用 B')
  await page.reload();await wait('已采用 B')
  assert.equal(await text('#o-letter'),'0.8 m')
  await wait('回看 C · 否决')
  await choose('#pick','pick_first')
  for(const [offset,batch,mode] of [[-200,'BC','margin'],[-900,'AB','margin'],[900,'AB','hide'],[0,'BC','glimpse']] as const){
    await click('#restore');await setMeasure('offset',offset)
    await choose('#batch',batch);await choose('#mode',mode)
    const counts=databaseCounts(db)
    await click('#run');await wait('请调整')
    assert.equal(await page.locator('.answers button').count(),0)
    assert.equal(databaseCounts(db).resolutions,counts.resolutions)
    assert.equal(await text('#o-height'),'1.6 m')
    await click('#stop')
  }
  await choose('#mode','hide');await choose('#batch','AB')
  await click('#run');await wait('已采用 B');await proof()
  await reopen();await proof()
  await click('#adopt')
  await click('#restore');await click('#run');await wait('推荐 B')
  assert.equal(await text('#o-height'),'1.6 m')
  await click('#stop')
  const base=databaseCounts(db)
  const perf=await page.evaluate(async()=>{
    const el=document.querySelector<HTMLInputElement>('#height')!
    const gl=document.querySelector('canvas')!.getContext('webgl2')!
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    const intervals:number[]=[],events:number[]=[],feedback:number[]=[]
    let prev=0
    for(let i=0;i<140;i++){
      const timestamp=await new Promise<number>(resolve=>requestAnimationFrame(resolve))
      if(i>=20)intervals.push(timestamp-prev)
      prev=timestamp
      const start=performance.now()
      el.value=String(1100+Math.abs(i%60-30)*20);el.dispatchEvent(new Event('input'))
      if(i>=20){
        events.push(performance.now()-start)
        requestAnimationFrame(()=>feedback.push(performance.now()-start))
      }
    }
    await new Promise(resolve=>requestAnimationFrame(resolve))
    const stats=(v:number[])=>{v.sort((a,b)=>a-b);return {median:v[60],p95:v[113],max:v[119]}}
    return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),fps:1000*120/intervals.reduce((a,b)=>a+b),frames:stats(intervals),handler:stats(events),feedback:stats(feedback)}
  })
  console.log('drag',JSON.stringify(perf))
  assert.deepEqual(base,databaseCounts(db))
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:390,height:844});await shot('small')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  assert.deepEqual(errors,[])
  appendFileSync('.cache/browser.jsonl',JSON.stringify({time:new Date().toISOString(),...perf})+'\n')
  console.log('Browser pass',databaseCounts(db))
}catch(e){console.log(errors,await text('body'));await shot('error');throw e}
finally{await chrome.close();await stopHost()}
finish()
