import * as T from 'three'
import type { SetData } from '@towardyou/ops-std'
import type {Field} from './api.ts'
type View='outside'|'front'|'back'
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
const TAU=Math.PI*2
export function createStage(canvas:HTMLCanvasElement,handle:HTMLElement,labels:HTMLElement[],onMove:(field:Field,value:number,finish:boolean)=>void,cancel:()=>void){
  const scene=new T.Scene(),renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'})
  renderer.setPixelRatio(Math.min(1.6,devicePixelRatio))
  const camera=new T.PerspectiveCamera(34,1,0.025,60)
  const outside=new T.Group(),wall=new T.Group(),letter=new T.Group()
  scene.add(wall,letter,outside)
  const mats=new Map<string,T.Material>()
  function mat(color:string){
    if(!mats.has(color))mats.set(color,new T.MeshLambertMaterial({color,side:T.DoubleSide}))
    return mats.get(color)!
  }
  const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(1,18,12)
  function mesh(parent:T.Object3D,g:T.BufferGeometry,m:T.Material,x:number,y:number,z:number,w=1,h=1,d=1){
    const obj=new T.Mesh(g,m)
    obj.position.set(x,y,z);obj.scale.set(w,h,d);parent.add(obj)
    return obj
  }
  const box=(p:T.Object3D,c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>mesh(p,cube,mat(c),x,y,z,w,h,d)
  const oval=(p:T.Object3D,c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>mesh(p,sphere,mat(c),x,y,z,w,h,d)
  const rod=(p:T.Object3D,c:string,x:number,y:number,z:number,r:number,h:number,b=r)=>mesh(p,new T.CylinderGeometry(r,b,h,20),mat(c),x,y,z)
  function texture(size:number,paint:(ctx:CanvasRenderingContext2D)=>void){
    const c=document.createElement('canvas');c.height=c.width=size;paint(c.getContext('2d')!)
    const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace
    return new T.MeshBasicMaterial({map:t,transparent:true,depthWrite:false,side:T.DoubleSide})
  }
  const shade=texture(96,g=>{
    const gradient=g.createRadialGradient(48,48,0,48,48,48)
    gradient.addColorStop(0,'#43291eb0');gradient.addColorStop(.6,'#50372946');gradient.addColorStop(1,'#50372900')
    g.fillStyle=gradient;g.fillRect(0,0,96,96)
  })
  const plane=new T.PlaneGeometry()
  const shadow=(p:T.Object3D,x:number,z:number,w:number,d:number,h=.008)=>mesh(p,plane,shade,x,h,z,w,d).rotateX(-Math.PI/2)
  const wood='#986544', dark='#463b30', honey='#d6a16a',blue='#255c56', brass='#f4be66'
  scene.add(new T.HemisphereLight(0xfff8ed,0xe1d9c4,1.68))
  const sun=new T.DirectionalLight(0xffe2bd,1.8)
  sun.position.set(-3,6,3);scene.add(sun)
  shadow(outside,0,-2,11,8,-.26)
  box(scene,dark,0,-.14,-2,6.36,.24,5.48)
  for(let i=0;i<21;i++)box(scene,['#cda47e','#d6b08b','#dbb38e','#d3ac86'][i%4]!,0,-.035,-4.59+i*.259,6.3,.07,.253)
  box(scene,'#eadcc4',0,1.41,-4.65,6.32,2.82,.14)
  box(scene,'#d9c9ae',-3.1,1.41,-2,.14,2.82,5.27)
  box(scene,wood,0,2.84,-4.65,6.4,.08,.2)
  box(scene,wood,-3.1,2.84,-2,.2,.08,5.3)
  box(scene,wood,-3.1,1.4,.64,.2,2.88,.1)
  box(scene,wood,3.12,1.41,-4.65,.12,2.87,.2)
  box(scene,wood,0,.075,-4.54,6.28,.15,.07)
  box(scene,wood,-3,.075,-2,.07,.15,5.27)
  // Light through the mullions on the left wall.
  box(scene,wood,-3.00,1.64,-1.64,.1,1.96,2.44)
  box(scene,'#fff6db',-2.94,1.64,-1.64,.04,1.82,2.31).material=new T.MeshBasicMaterial({color:'#fff2ce'})
  for(let i=0;i<4;i++)box(scene,honey,-2.91,1.64,-2.78+i*.765,.055,1.83,.039)
  for(const y of [1.27,2.04])box(scene,honey,-2.91,y,-1.64,.055,.04,2.3)
  for(let i=0;i<3;i++)mesh(scene,plane,new T.MeshBasicMaterial({transparent:true,color:'#fff2bc',opacity:.25,depthWrite:false}),-1.86,.006,-2.25+.7*i,2.15,.56).rotateX(-Math.PI/2).rotateZ(-.25)
  // The landscape is made of layered ink shapes, shared in every view.
  const art=texture(256,g=>{
    g.fillStyle='#f9ebce';g.fillRect(0,0,256,256)
    g.fillStyle='#df733b';g.beginPath();g.arc(169,77,34,0,TAU);g.fill()
    ;['#bbc6ae','#77948c','#285650'].forEach((color,i)=>{
      g.fillStyle=color;g.beginPath();g.moveTo(0,256)
      for(let x=0;x<=256;x++)g.lineTo(x,123+i*40+Math.sin(x*.021+i*2)*29+Math.cos(x*.045)*7)
      g.lineTo(256,256);g.fill()
    })
  })
  box(scene,dark,-1.57,1.88,-4.51,1.26,1.29,.08)
  box(scene,'#fff8ee',-1.57,1.88,-4.455,1.19,1.22,.04)
  mesh(scene,plane,art,-1.57,1.88,-4.426,1,1.02)
  const table=new T.Group();scene.add(table)
  shadow(scene,.04,-4,3.4,1.5)
  box(table,wood,0,-.16,-4.12,2.04,.12,.64)
  box(table,'#75482c',0,-.31,-4.12,1.94,.20,.56)
  for(let i=-1;i<=1;i++){
    box(table,'#ae724b',i*.64,-.31,-3.836,.61,.166,.018)
    oval(table,brass,i*.64,-.31,-3.815,.032,.016,.017)
  }
  const legs=[-1,1].flatMap(i=>[-1,1].map(j=>box(scene,dark,i*.88,.3,-4.12+j*.21,.066,.6,.065)))
  rod(table,'#526f6b',-.68,.035,-4.17,.076,.27,.127)
  for(let i=0;i<5;i++)oval(table,'#4e6f4a',-.7+.049*i,.29,-4.16,.049,.22,.04).rotation.z=(2-i)*.35
  for(let i=0;i<3;i++)box(table,[blue,honey,'#f7e2c6'][i]!,.62,-.07+.065*i,-4,.42,.06,.235).rotation.y=i*.1
  const mail=texture(512,g=>{
    g.fillStyle='#f27835';g.fillRect(0,0,512,512)
    g.fillStyle='#ba391c';g.beginPath();g.moveTo(0,0);g.lineTo(256,350);g.lineTo(512,0);g.fill()
    g.fillStyle='#ff9b49';g.beginPath();g.moveTo(0,0);g.lineTo(256,310);g.lineTo(512,0);g.fill()
    g.fillStyle='#ab3827';g.beginPath();g.ellipse(256,303,24,48,0,0,TAU);g.fill()
  })
  mail.transparent=false;mail.depthWrite=true
  mesh(letter,plane,mail,0,0,-4,.4,.2)
  // A zero-thickness face keeps the rendered silhouette identical to the geometry.
  const panels=new T.Group();wall.add(panels)
  mesh(panels,plane,mat(blue),0,.5,0,1.6,1)
  for(const x of [-.779,.779])mesh(panels,plane,mat('#163f3c'),x,.5,.0001,.042,1)
  for(const y of [.04,.76,.97])mesh(panels,plane,mat('#386f63'),0,y,.0001,1.54,.016)
  for(let i=-9;i<=9;i++)mesh(panels,plane,mat('#32685f'),i*.077,.40,.00015,.013,.69)
  shadow(wall,0,0,2.65,.65)
  for(const x of [-.68,.68])box(wall,dark,x,.037,0,.12,.074,.42)
  // Reading lamp and a potted fern sit clear of both lines of sight.
  shadow(scene,1.85,-4.08,1.3,.92);rod(scene,dark,1.85,.045,-4.08,.31,.065)
  rod(scene,wood,1.85,.95,-4.08,.026,1.87);rod(scene,'#f7d494',1.85,1.85,-4.08,.224,.43,.43)
  oval(scene,'#ffe7ad',1.85,1.63,-4.08,.18,.085,.18)
  const light=new T.PointLight(0xffc477,3,2.9);light.position.set(1.85,1.6,-4);scene.add(light)
  shadow(scene,-2.44,-3.72,1.55,1.4);rod(scene,'#b35e42',-2.44,.31,-3.72,.3,.60,.21)
  for(let i=0;i<13;i++){
    const a=i*2.4,r=.22+.12*Math.cos(i)
    const leaf=oval(scene,i%2?'#315f44':'#6f8a4d',-2.44+r*Math.sin(a),.89+.18*Math.sin(i*2),-3.72+r*Math.cos(a),.13,.59,.07)
    leaf.rotation.order='YXZ';leaf.rotation.y=a;leaf.rotation.x=.45+.4*r
  }
  // A person and a physical camera are only markers in the cutaway.
  const actor=new T.Group();outside.add(actor)
  shadow(actor,0,0,1.2,.72)
  for(const x of [-.112,.112]){
    rod(actor,'#273c44',x,.36,0,.083,.67)
    oval(actor,dark,x,.071,-.04,.099,.072,.16)
    oval(actor,'#b25c32',x*2,1.01,-.02,.081,.34,.09).rotation.x=-.24
  }
  rod(actor,'#c9703e',0,1,0,.176,.75,.257)
  oval(actor,'#efab60',0,1.36,0,.24,.11,.24)
  oval(actor,'#e1ae7e',0,1.58,-.02,.192,.228,.192)
  oval(actor,'#433329',0,1.68,.04,.218,.203,.22)
  oval(actor,'#433329',0,1.49,.16,.18,.2,.10)
  const rig=new T.Group();outside.add(rig);rig.position.set(-2,0,0);rig.rotation.y=-.464
  shadow(rig,0,0,1.1,.8)
  for(let i=0;i<3;i++){
    const a=i*TAU/3
    const leg=rod(rig,'#37403c',.16*Math.sin(a),.729,.16*Math.cos(a),.022,1.48)
    leg.rotation.order='YXZ';leg.rotation.y=a;leg.rotation.x=-.215
  }
  box(rig,'#243638',0,1.6,0,.43,.285,.26)
  rod(rig,'#343a38',0,1.6,-.207,.10,.19).rotation.x=Math.PI/2
  box(rig,'#708e8b',0,1.6,.133,.27,.17,.022)
  oval(rig,'#faba62',.16,1.67,.135,.02,.02,.01)
  // Desk companion shares the room, but never occludes an authored shot.
  const bot=new T.Group();outside.add(bot);bot.position.set(1.98,0,-1.55)
  shadow(bot,0,0,1.28,.85)
  rod(bot,blue,0,.255,0,.19,.37,.26)
  rod(bot,brass,0,.10,0,.27,.05)
  oval(bot,'#f7edd0',0,.595,0,.36,.289,.31)
  oval(bot,'#1c3b38',0,.59,.19,.298,.19,.168)
  for(const side of [-1,1]){
    oval(bot,'#f7edd0',side*.246,.27,.04,.074,.125,.087).rotation.z=side*.5
    oval(bot,'#b8f5de',side*.103,.595,.344,.03,.06,.018)
  }
  rod(bot,dark,0,.92,0,.016,.14)
  const lamp=oval(bot,brass,0,1,0,.056,.056,.056)
  const rays=[-2,0].map((x,i)=>{
    const geo=new T.BufferGeometry().setFromPoints([v(x,1.6,0),v(0,1,-4)])
    const line=new T.Line(geo,new T.LineDashedMaterial({color:i?'#fff3c9':'#fff9ed',dashSize:.09,gapSize:.065,transparent:true,opacity:.9}))
    outside.add(line);return line
  })
  let mode:View='outside',yaw=.61,pitch=.47,zoom=1
  let data:SetData, raf=0
  function anchor(el:HTMLElement,world:T.Vector3){
    world.project(camera)
    el.style.left=((world.x+1)*50)+'%';el.style.top=((1-world.y)*50)+'%'
  }
  function draw(){
    raf=0
    if(!data)return
    const width=canvas.clientWidth, height=canvas.clientHeight
    if(!width||!height)return
    if(Math.round(canvas.width/renderer.getPixelRatio())!==width||Math.round(canvas.height/renderer.getPixelRatio())!==height)renderer.setSize(width,height,false)
    camera.aspect=width/height
    outside.visible=mode==='outside'
    if(outside.visible){
      camera.fov=34
      const r=Math.max(12.04,16.55/camera.aspect)/zoom
      camera.position.set(r*Math.sin(yaw)*Math.cos(pitch),.72+r*Math.sin(pitch),-2+r*Math.cos(yaw)*Math.cos(pitch))
      camera.lookAt(0,.72,-2)
    }else{
      camera.fov=mode==='back'?48:35
      camera.position.set((mode==='back'?data.eyeX:data.cameraX)/1000,1.6,0)
      camera.lookAt(0,1.12,-4)
    }
    camera.updateProjectionMatrix();camera.updateMatrixWorld()
    const x=data.offset/1000,h=data.height/1000,y=data.letter/1000
    actor.position.x=data.eyeX/1000;rig.position.x=data.cameraX/1000
    rig.rotation.y=Math.atan2(rig.position.x,4)
    wall.position.set(x,0,-2);panels.scale.y=h
    table.position.y=letter.position.y=y
    for(const leg of legs){leg.scale.y=y-.4;leg.position.y=leg.scale.y/2}
    for(const [i,l] of rays.entries()){const pos=l.geometry.getAttribute('position');pos.setX(0,i?actor.position.x:rig.position.x);pos.setY(1,y);pos.needsUpdate=true;l.computeLineDistances()}
    renderer.render(scene,camera)
    anchor(handle,v(x,h,-2))
    anchor(labels[0]!,v(rig.position.x,0,.39));anchor(labels[1]!,v(actor.position.x,0,.45))
    handle.hidden=!outside.visible
    for(const b of labels)b.hidden=!outside.visible
  }
  function paint(){if(!raf)raf=requestAnimationFrame(draw)}
  new ResizeObserver(paint).observe(canvas)
  const ray=new T.Raycaster()
  let gesture:{x:number;y:number;field:Field|'orbit';start:number;angle:number; pitch:number;scale:number}|undefined
  function down(e:PointerEvent){
    if(mode!=='outside'||gesture||!data)return
    const r=canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera)
    const hit=ray.intersectObjects([actor,rig,wall],true)[0]?.object.parent
    const field=e.currentTarget===handle?'height':hit===actor?'eyeX':hit===rig?'cameraX':hit===panels||hit===wall?'offset':'orbit'
    const pos=(x:number,y:number)=>v(x,y,-2).project(camera)
    const scale=field==='height'?Math.abs(pos(0,1.6).y-pos(0,.6).y)*r.height/2:Math.abs(pos(1,1).x-pos(0,1).x)*r.width/2
    gesture={field,x:e.clientX,y:e.clientY,start:field==='orbit'?0:data[field],angle:yaw,pitch,scale}
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  function move(e:PointerEvent,end=false){
    if(!gesture)return
    const g=gesture
    if(end)gesture=undefined
    const dx=e.clientX-g.x,dy=e.clientY-g.y
    if(g.field==='orbit'){
      yaw=T.MathUtils.clamp(g.angle-dx*.007,-.78,1.28)
      pitch=T.MathUtils.clamp(g.pitch+dy*.005,.18,1.38);paint()
    }else onMove(g.field,Math.round(g.start+1000*(g.field==='height'?-dy:dx)/g.scale),end)
  }
  for(const el of [handle,canvas]){
    el.addEventListener('pointerdown',down)
    el.addEventListener('pointermove',e=>move(e))
    el.addEventListener('pointerup',e=>move(e,true))
    el.addEventListener('pointercancel',()=>{gesture=undefined;cancel()})
  }
  function magnify(amount:number){zoom=T.MathUtils.clamp(zoom+amount,.7,1.9);paint()}
  canvas.addEventListener('wheel',e=>{if(mode==='outside'){e.preventDefault();magnify(-Math.sign(e.deltaY)*.095)}},{passive:false})
  return {render(d:SetData,m:View,waiting:boolean){
      data=d;mode=m
      bot.rotation.y=waiting?yaw:-.78
      lamp.material=mat(waiting?'#ee7045':brass)
      paint()
    },magnify,
    reset(){yaw=.61;pitch=.47;zoom=1;paint()},cancel(){gesture=undefined;cancel()}}
}
