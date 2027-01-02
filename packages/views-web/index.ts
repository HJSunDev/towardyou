import './studio.css'
import {Engine,object,encode,type Overlay,type Proposal,type Store} from '@towardyou/kernel'
import {operators,ptr,scratch,type SetData} from '@towardyou/ops-std'
import {createStage} from './stage.ts'
import type {Command,Field,StudioState,Wiring} from './api.ts'
const $=<T extends HTMLElement=HTMLButtonElement>(id:string)=>document.getElementById(id) as T
const glyphs={
  cube:'M12 2 2.8 7v10L12 22l9.2-5V7L12 2Zm0 10L3 7m9 5 9-5m-9 5v10',
  camera:'M3 6h12v12H3z M15 10l6-3v10l-6-3',
  eye:'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  flip:'M5 8a8 8 0 0 1 14-1L21 10M21 4v6h-6M19 16a8 8 0 0 1-14 1l-2-3m0 6v-6h6',
  swap:'M7 21V3L3 7m4-4 4 4M17 3v18l-4-4m4 4 4-4',
  plus:'M12 5v14M5 12h14',minus:'M5 12h14',
  focus:'M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  user:'M7 7a5 5 0 1 0 10 0 5 5 0 1 0-10 0ZM3 22a9 8 0 0 1 18 0',
  partner:'M3 10Q3 6 7 6h10q4 0 4 4v6q0 4-4 4H7q-4 0-4-4zM12 6V2M9 2h6M8 12v2m8-2v2M1 12v3m22-3v3',
  check:'m4 12 5 5L20 6',pick:'m5 3 14 9-6 1 4 7-3 2-4-7-4 4Z',
  guard:'M12 2 4 5v7q0 6 8 10 8-4 8-10V5zM8 12l3 3 5-6',
  play:'M6 4v16l13-8Z',info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.5',
  cross:'m6 6 12 12M6 18 18 6',
  updown:'M12 2v20m-5-5 5 5 5-5M7 7l5-5 5 5'
}
function icon(k:keyof typeof glyphs){return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${glyphs[k]}"/></svg>`}
const ranges:Record<Field,[string,number,number]>={height:['隔板高度',850,1900],offset:['左右移动',-900,900],letter:['信封中心高度',550,1250],cameraX:['相机',-2500,-1100],eyeX:['人物',-700,2000]}
const fields:Field[]=['height','offset','letter']
const conditions={hide:'她完全看不见',margin:'她完全看不见，贴边另问',glimpse:'她只看见一部分'}
const toggler=(id:string,label:string)=>`<button class="toggle" id="${id}" role="switch" aria-label="${label}"></button>`
$('app').innerHTML=`
<header><div class="identity"><svg viewBox="0 0 32 32"><path d="m3 7 11 9L3 25M15 7l11 9-11 9"/></svg>TowardYou</div>
<span class="crumb">排演工作室</span><span class="intent">让观众比她早一步发现橙色信封</span><div class="space"></div><span id="save"></span><button id="help">${icon('info')} 操作指南</button></header>
<div class="desk">
<section class="viewport" aria-label="三维排演现场">
  <div id="area">
    <canvas id="world" aria-label="按住空白处旋转，滚轮缩放，横拖隔板移动"></canvas>
    <div class="scene-title"><div><i></i> 场景 01</div><h1>晚归</h1></div>
    <div class="views">
      <button data-cam="outside">${icon('cube')} 全景</button><button data-cam="front">${icon('camera')} 相机</button><button data-cam="back">${icon('eye')} 人物</button>
    </div>
    <button id="handle" title="上下拖动改变隔板高度" aria-label="上下拖动改变隔板高度">${icon('updown')}<span></span></button>
    <button id="camLabel" class="point" data-cam="front">${icon('camera')} 相机</button>
    <button id="personLabel" class="point" data-cam="back">${icon('user')} 她</button>
    <div class="zoom"><button id="more" aria-label="放大">${icon('plus')}</button><button id="less" aria-label="缩小">${icon('minus')}</button><button id="fit" aria-label="全景复位">${icon('focus')}</button></div>
    <div class="notice" id="peek" hidden></div>
  </div>
  <div class="readout">
    <div class="sight">
      <button data-cam="front">${icon('camera')}<span>相机看见<b id="front"></b></span></button>
      <button id="flip" aria-label="翻看另一面" title="翻看另一面 (F)">${icon('flip')}</button>
      <button data-cam="back">${icon('eye')}<span>她看见<b id="back"></b></span></button>
    </div>
    <button id="give"></button>
  </div>
  <div class="controls">${fields.map(f=>`<label><span>${ranges[f][0]}<output id="o-${f}"></output></span><input type="range" aria-label="${ranges[f][0]}" id="${f}" min="${ranges[f][1]}" max="${ranges[f][2]}"></label>`).join('')}
  <button id="restore" title="恢复初始摆位，保留搭档的做法">${icon('flip')} 复位</button></div>
</section>
<aside>
  <div class="panelTitle"><div id="avatar">${icon('partner')}</div><div><h2>搭档的工作台</h2><small>本地排演 · 固定候选</small></div></div>
  <div class="setup">
    <div class="row"><h3>候选摆法</h3><select id="batch" aria-label="候选批次"><option value="AB">A + B　常规</option><option value="BC">B + C　贴边</option><option value="ABC">全部三版</option></select></div>
    <div id="candidates"></div>
    <div class="row"><h3>工作顺序</h3><button id="swap">${icon('swap')} 调换顺序</button></div>
    <div id="sequence">
      <div id="checkStep" class="node"><i>${icon('eye')}</i><div><b>双面检查</b><select aria-label="检查条件" id="mode">${Object.entries(conditions).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></div>${toggler('check','交给搭档检查')}</div>
      <div id="pickStep" class="node"><i>${icon('pick')}</i><div><b>挑选方案</b><select aria-label="由谁挑选" id="pick"><option value="pick_first">搭档选第一版</option><option value="human_pick">我来挑</option><option value="none">不挑选，保留列表</option></select></div></div>
      <div id="adoptStep" class="node"><i>${icon('guard')}</i><div><b>受托直接采用</b><small id="power"></small></div>${toggler('adopt','受托直接采用')}</div>
    </div>
    <div id="consequence"></div>
  </div>
  <div id="response" aria-live="polite"></div>
  <div class="actions"><button id="stop">结束本次</button><button class="primary" id="run"></button></div>
</aside>
</div>
<div id="error" role="alert" hidden></div>
<dialog id="guide"><button id="close" aria-label="关闭">${icon('cross')}</button><h2>和搭档排一次《晚归》</h2>
<p>观众先看见整封信，她这时还看不见。用左侧相机和门口的眼睛，试试怎么摆。全景下可以左右拖动相机或人物，搭档也从新位置看。</p>
<ol><li>上下拖隔板上的标记，或横拖板面。按住空白处转动，滚轮缩放。点击相机或人物进入视点，按 F 翻面，Esc 返回。</li>
<li>把双面观察交给搭档。先挑再查会卡在 A；改成先查再挑，B 可以通过。</li>
<li>换成 B + C，选“她完全看不见，贴边另问”。C 的可见面积是 0%，但没有遮挡余量。这时只问你能否接受零余量。选普通“她完全看不见”就直接算通过。</li>
<li>默认只推荐。采用按钮上的版本才会写进现场。打开“受托直接采用”后，发出新委托才授权搭档替你落定。</li></ol>
<p>改做法只影响下一单。拖动真实现场会改变当前材料，冲突时重新委托。数据保存在本机。</p></dialog>`
let state:StudioState, engine:Engine, cam:'outside'|'front'|'back'='outside',preview='',busy=false,draft:Overlay|null=null
let messageTimer:number,notified=0,historyView=false
function notice(message:string){
  $('error').textContent=message;$('error').hidden=false
  clearTimeout(messageTimer);messageTimer=window.setTimeout(()=>$('error').hidden=true,4200)
}
function select(id:string){return $<HTMLSelectElement>(id)}
const range=(id:string)=>$<HTMLInputElement>(id)
const stage=createStage($<HTMLCanvasElement>('world'),$('handle'),[$('camLabel'),$('personLabel')],move,()=>{draft=null;display()})
function current(id:string){return state.candidates.find(p=>p.id===id)}
function observe(ov:Overlay|null):SetData{
  const o=engine.pull(state.root,ov)
  if(o.tag!=='ready')throw Error('无法读取现场')
  return o.value as SetData
}
const fmt=(n:number)=>String(Number((n/1000).toFixed(3)))+' m'
const percent=(v:number)=>Number((100*v).toFixed(5))+'%'
function display(){
  const frozen=historyView&&preview?state.adopted?.views[preview]:undefined
  const data=frozen??observe(draft??current(preview)??null)
  stage.render(data,cam,state.outcome?.tag==='pending')
  $('area').classList.toggle('inside',cam!=='outside')
  $('front').textContent=percent(data.pair.front.visible)
  $('back').textContent=percent(data.pair.back.visible)+(data.pair.back.contact?' · 贴边':'')
  $('handle').querySelector('span')!.textContent=fmt(data.height)
  for(const f of fields){
    range(f).value=String(data[f]);$('o-'+f).textContent=fmt(data[f])
    range(f).style.setProperty('--amount',((data[f]-ranges[f][1])/(ranges[f][2]-ranges[f][1])*100)+'%')
    range(f).disabled=!!preview
  }
  $('handle').style.visibility=preview?'hidden':''
  $('save').textContent=draft?'试摆中 · 松手保存':frozen?'采用时的记录 · 只读':preview?'正在试看 · 现场未变':'本机已保存 · r'+state.rev
  $('personLabel').title='横拖人物移动眼点 · '+fmt(data.eyeX)
  $('camLabel').title='横拖相机移动机位 · '+fmt(data.cameraX)
  document.querySelectorAll<HTMLElement>('[data-cam]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.cam===cam)))
  document.querySelector<HTMLElement>('.zoom')!.hidden=cam!=='outside'
  $('peek').hidden=!preview
  $('peek').innerHTML=`${frozen?'采用时 · '+preview+' 版':'试看 '+preview}　<button id="leave">返回现场 ${icon('cross')}</button>`
  $('leave').onclick=()=>{preview='';historyView=false;render()}
}
function move(field:Field,x:number,finish:boolean){
  if(!state||busy||preview)return
  const [,min,max]=ranges[field],value=Math.min(max,Math.max(min,x))
  draft=engine.put(ptr(state.control,field),value,scratch(state.rev))
  display()
  if(finish){
    draft=null
    if(state.actual[field]!==value)void send({action:'move',field,value})
    else display()
  }
}
for(const f of fields){
  range(f).oninput=e=>move(f,Number((e.target as HTMLInputElement).value),false)
  range(f).onchange=e=>move(f,Number((e.target as HTMLInputElement).value),true)
}
function applyState(s:StudioState){
  state=s
  const live=new Map(state.units.map(u=>[u.id,u]))
  const local:Store={live,rev:s.rev,roots:new Set([s.root]),read:id=>live.get(id),resolution:()=>undefined,receipt:()=>undefined}
  engine=new Engine(local,operators)
  preview='';draft=null;historyView=false
  const frame=engine.pull(s.root)
  if(frame.tag!=='ready'||frame.digest!==s.frameDigest||encode(frame.value)!==encode(s.actual))throw Error('主机与视图结果不一致')
  $('world').dataset.digest=frame.digest
  render()
}
async function sync(){
  const res=await fetch('/api/studio')
  if(!res.ok)throw Error('无法连接工作室')
  const s=await res.json() as StudioState
  if(!state||s.rev>=state.rev&&!busy&&!draft)applyState(s)
}
async function send(cmd:Command){
  if(busy)return
  busy=true
  $('app').setAttribute('aria-busy','true')
  try{
    const response=await fetch('/api/studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...cmd,rev:state.rev})})
    if(!response.ok){const r=await response.json();throw Error(r.error==='cas_slot_conflict'?'现场已变，保留你的改动。请重新委托。':'现场已更新，请在新版本上重试。')}
    applyState(await response.json())
  }catch(e){notice((e as Error).message);notified=state.rev+1}
  finally{busy=false;$('app').removeAttribute('aria-busy');if(notified>state.rev)void sync().catch(()=>notice('等待本地主机重新连接'))}
}
const wire=(delta:Partial<Wiring>)=>send({action:'wire',wiring:{...state.wiring,...delta}})
const give=()=>wire({order:state.wiring.order==='off'?'pre':'off'})
$('give').onclick=give;$('check').onclick=give
$('adopt').onclick=()=>wire({adopt:!state.wiring.adopt})
$('swap').onclick=()=>wire({order:state.wiring.order==='pre'?'post':'pre'})
for(const id of ['checkStep','pickStep']){
  const el=$(id)
  el.ondragstart=e=>{if(e.dataTransfer)e.dataTransfer.setData('text/plain',id)}
  el.ondragover=e=>{if(el.draggable){e.preventDefault();el.classList.add('over')}}
  el.ondragleave=el.ondragend=()=>el.classList.remove('over')
  el.ondrop=e=>{
    e.preventDefault();el.classList.remove('over')
    if(e.dataTransfer?.getData('text/plain')===(id==='checkStep'?'pickStep':'checkStep'))$('swap').click()
  }
}
for(const f of ['pick','mode','batch'])select(f).onchange=()=>wire({[f]:select(f).value})
$('run').onclick=()=>send({action:'run'})
$('stop').onclick=()=>send({action:'stop'})
$('restore').onclick=()=>{cam='outside';stage.reset();void send({action:'restore'})}
$('fit').onclick=()=>stage.reset()
$('more').onclick=()=>stage.magnify(.15)
$('less').onclick=()=>stage.magnify(-.15)
$('help').onclick=()=>$<HTMLDialogElement>('guide').showModal()
$('close').onclick=()=>$<HTMLDialogElement>('guide').close()
document.querySelectorAll<HTMLElement>('[data-cam]').forEach(el=>el.onclick=()=>{cam=el.dataset.cam as typeof cam;display()})
$('flip').onclick=()=>{cam=cam==='back'?'front':'back';display()}
window.addEventListener('keydown',e=>{
  if(!state||$<HTMLDialogElement>('guide').open)return
  if(e.key.toLowerCase()==='f'&&!e.ctrlKey&&!e.metaKey)$('flip').click()
  if(e.key==='Escape'){preview='';historyView=false;cam='outside';stage.cancel();render()}
})
function condition(w:Wiring){
  return w.order==='off'?'不检查':'相机拍全，'+conditions[w.mode]
}
function result(){
  const out=state.outcome
  if(!out){
    const saved=state.adopted
    if(saved)return [(state.edition?'已采用 ':'上次采用 ')+saved.selected+' 版','采用时 · '+condition(saved.method)+'。'+(state.edition?'':'当前摆位已改变。')]
    return state.edition?['已采用 '+state.edition+' 版','早期版本未保存检查明细。']:['等你交代','点候选试看。把两面交给搭档，它会检查相机是否拍全、她能否看见。']
  }
  if(out.tag==='conflict')return ['请调整做法',({
    all_filtered:'没有通过检查的方案。先挑再查时，我不会偷偷换成另一版。',
    cas_slot_conflict:'现场在委托后变了。你的改动已保留，请重新委托。',
    unpicked_proposal_list:'剩一版也是列表，先装上挑选才能受托采用。'
  } as Record<string,string>)[out.reason]??'检查未完成，请重新委托。']
  if(out.tag==='pending')return out.requests[0]?.subKey?['请复核遮挡余量','她看见 0%，但刚好贴边。能接受这一版没有余量吗？'+(state.current?.adopt?'本次已授权直接采用。':'')]:['请挑选一版','从下面选一版。'+(state.current?.adopt?'通过检查后直接采用。':state.current?.order==='post'?'选中后只检查这版。':'选择后只推荐，不改现场。')]
  if(Array.isArray(out.value))return ['保留 '+out.value.map(p=>p.id).join('、')+' 版','仅给出列表，还没有挑选或采用。']
  if(object(out.value)&&out.value.tier==='proposal')return ['推荐 '+out.value.id+' 版','现场尚未改变。可以先看看这一版。']
  return ['等待中','']
}
function render(){
  const w=state.wiring,checking=w.order!=='off'
  select('batch').value=w.batch;select('pick').value=w.pick;select('mode').value=w.mode
  $('give').innerHTML=checking?icon('check')+' 已交给搭档 · 取下':icon('plus')+' 交给搭档检查'
  $('give').classList.toggle('attached',checking)
  $('check').setAttribute('aria-checked',String(checking));$('adopt').setAttribute('aria-checked',String(w.adopt))
  $('swap').disabled=!checking||w.pick==='none'
  $('checkStep').draggable=$('pickStep').draggable=!$('swap').disabled
  $('checkStep').classList.toggle('off',!checking)
  $('pickStep').classList.toggle('off',w.pick==='none')
  $('adoptStep').classList.toggle('trusted',w.adopt)
  $('sequence').insertBefore(w.order==='post'?$('pickStep'):$('checkStep'),$('sequence').firstChild)
  $('power').textContent=w.adopt?'发出委托即授权写入':'只递给我看'
  const changed=state.current&&encode(w)!==encode(state.current)
  $('consequence').textContent=changed&&state.current?'本单锁定 · '+condition(state.current)+' · '+(state.current.adopt?'直接采用':'仅推荐')+'。上方改动下次生效。':
    w.pick==='none'?w.adopt?'缺少挑选步骤，不能直接采用。':'只留下列表，不会自动选一版。':
    [w.order==='pre'?'逐版检查':'',w.pick==='human_pick'?'我来选':'取首项',w.order==='post'?'只查选中项':'',w.adopt?'正式采用':'递来试看'].filter(Boolean).join(' → ')
  $('candidates').innerHTML=state.candidates.map(p=>{
    const d=observe(p)
    return `<button data-preview="${p.id}" aria-pressed="${!historyView&&p.id===preview}"><b>${p.id}</b><span>${fmt(d.height)} 板</span><small>信高 ${fmt(d.letter)}</small></button>`
  }).join('')
  const [title,body]=result()
  const box=$('response')
  box.innerHTML=`<h3>${title}</h3><p>${body}</p>`
  const out=state.outcome
  const status=(t:StudioState['checked'][number])=>{
    if(t.value===true)return '通过'
    if(t.value===false||t.value==='error')return '未过'
    if(t.approved)return '核准'
    return out?.tag==='pending'&&out.requests.some(q=>object(q.payload)&&object(q.payload.candidate)&&q.payload.candidate.id===t.id)?'待复核':'否决'
  }
  const past=!state.current&&!!state.adopted
  if(state.checked.length)box.innerHTML+=`<div class="evidence">${state.checked.map(t=>`<button data-preview="${t.id}" data-past="${past}" aria-pressed="${past===historyView&&preview===t.id}" ${past&&!state.adopted?.views[t.id]?'disabled':''}>${past?'回看 ':''}${t.id} · ${status(t)}</button>`).join('')}</div>`
  const actions=document.createElement('div');actions.className='answers';box.append(actions)
  function button(text:string,click:()=>void){
    const b=document.createElement('button');b.textContent=text;b.onclick=click;actions.append(b)
  }
  if(out?.tag==='pending')for(const req of out.requests){
    const payload=req.payload as {candidate?:Proposal}
    const id=payload.candidate?.id
    if(id)button('看 '+id+' 版',()=>{preview=id;cam='back';render()})
    for(const answer of req.options??[])button(id?(answer?'接受':'不接受'):'选 '+answer,()=>send({action:'answer',request:req,answer}))
  }
  if(out?.tag==='ready'&&object(out.value)&&out.value.tier==='proposal'){
    const id=String(out.value.id)
    button('试看 '+id,()=>{preview=id;render()})
    button('采用推荐的 '+id+' 版',()=>send({action:'apply'}))
  }
  document.querySelectorAll<HTMLElement>('[data-preview]').forEach(b=>b.onclick=()=>{
    const historical=b.dataset.past==='true'
    preview=historyView===historical&&preview===b.dataset.preview?'':b.dataset.preview!
    historyView=!!preview&&historical
    render()
  })
  $('stop').hidden=!state.current
  $('run').innerHTML=icon('play')+(state.current?'重新委托':'开始委托')+(w.adopt?'并采用':'')
  $('adopt').disabled=w.pick==='none'&&!w.adopt
  if(w.pick==='none')$('power').textContent='需要先挑选单个方案'
  display()
}
await sync()
const stream=new EventSource('/api/events')
stream.onmessage=e=>{notified=Number(e.data);if(notified>state.rev&&!busy&&!draft)void sync()}
stream.onerror=()=>{$('save').textContent='正在重连本机…'}
stream.onopen=()=>{if(!draft)display()}
