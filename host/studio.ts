import {Engine,Gate,Trace,object,signed,conflict,propKey,encode,type Proposal,type Adoption,type Finding} from '@towardyou/kernel'
import {SQLite} from '@towardyou/kernel/sqlite'
import {operators,ptr,scratch,val,type SetData} from '@towardyou/ops-std'
import {studio,connections,startTask,candidates,method,stageValues,type Method} from '@towardyou/bootstrap'
import type {StudioState} from '@towardyou/views-web/api'

function wiring(v:unknown):Method{
  if(!object(v)||!['pre','post','off'].includes(String(v.order))||!['pick_first','human_pick','none'].includes(String(v.pick))||
    !['AB','BC','ABC'].includes(String(v.batch))||typeof v.adopt!=='boolean'||!['hide','glimpse','margin'].includes(String(v.mode))||
    Object.values(v).some(x=>typeof x!=='string'&&typeof x!=='boolean'))throw Error('invalid_wiring')
  return v as unknown as Method
}
export class Studio{
  store:SQLite
  engine:Engine
  gate:Gate
  private archive:StudioState['adopted']=null
  constructor(file:string){
    this.store=new SQLite(file)
    if(this.store.rev===0)this.store.write(studio())
    this.engine=new Engine(this.store,operators)
    this.gate=new Gate(this.store,this.engine)
    this.gate.recordSlots.set('job','adoption')
  }
  get job(){return this.store.live.get('job')!.root!}
  private methodAt(at:number){
    return method(new Map(['partner','adopt','keep','choose','test'].map(id=>[id,this.store.read(id,at)!])))
  }
  private lastAdoption(){
    const s=this.store,slot=s.live.get('job')!.slots.adoption
    if(slot?.kind!=='val')return null
    const data=slot.value as Adoption
    if(this.archive?.atRev===data.atRev)return this.archive
    // Reconstruct only the view from the pre-commit horizon. Never rerun the verdict.
    const read=(id:string,at:number)=>s.read(id,Math.min(at,data.atRev))
    const live=new Map([['job',read('job',data.atRev)!]])
    const frozen=new Engine({rev:data.atRev,read,live,roots:new Set(),resolution:()=>undefined,receipt:()=>undefined},operators)
    const source=read('source',data.pinnedRev)!.slots.out!
    const views:Record<string,SetData>={}
    if(source.kind==='val')for(const candidate of source.value as Proposal[]){
      const frame=frozen.evalSlot(ptr('frame'),candidate,'job')
      if(frame.tag==='ready')views[candidate.id]=frame.value as SetData
    }
    this.archive={...data,method:this.methodAt(data.pinnedRev),views}
    return this.archive
  }
  snapshot(advance=false):StudioState{
    const s=this.store,job=this.job,report:Finding[]=[]
    const response=job.active?this.engine.pull('job',null,undefined,report):null
    let outcome=response
    if(response?.tag==='ready'&&signed(response.value)){
      if(advance){
        const result=this.gate.stepHost().outcomes.job!
        outcome=result.tag==='conflict'?result:null
      }else{
        const tr=new Trace()
        this.engine.pull('job',null,tr)
        const p=response.value.proposal,changed=s.changed(p,tr.reads.get(propKey(p))??[])
        outcome=changed?conflict('cas_slot_conflict',changed):conflict('adoption_not_completed')
      }
    }
    const frame=this.engine.pull('frame')
    if(frame.tag!=='ready')throw Error('invalid_frame')
    const next=method(s.live),active=this.job.active
    const edition=s.live.get('stage')!.slots.edition
    const at=job.pinnedRev??s.rev
    const current=active?this.methodAt(at):null,adopted=this.lastAdoption()
    const source=s.read('source',at)!.slots.out!
    return {rev:s.rev,wiring:next,current,epoch:job.epoch??0,root:'frame',control:'controls',source:'本地预设',
      units:['stage','controls','camera','eyes','frame','pair'].map(id=>s.live.get(id)!),
      candidates:active&&source.kind==='val'?source.value as Proposal[]:candidates(next.batch,s.rev),
      outcome,actual:frame.value as SetData,frameDigest:frame.digest,edition:edition?.kind==='val'?String(edition.value):'',
      adopted,checked:active?report:adopted?.checks??[]}
  }
  act(data:unknown){
    const s=this.store,j=this.job
    if(!object(data)||data.rev!==s.rev)throw Error('stale_view')
    const stop={root:{...j,active:false}}
    switch(data.action){
      case 'wire':s.write(connections(wiring(data.wiring)));break
      case 'move':{
        const name=data.field,x=data.value
        if(name!=='height'&&name!=='offset'&&name!=='letter'&&name!=='eyeX'&&name!=='cameraX')throw Error('invalid_field')
        const [min,max]={offset:[-900,900],height:[850,1900],letter:[550,1250],eyeX:[-700,2000],cameraX:[-2500,-1100]}[name]
        if(typeof x!=='number'||!Number.isSafeInteger(x)||x<min!||x>max!)throw Error('invalid_measure')
        const changes=this.engine.put(ptr('controls',name),x,scratch(s.rev)).units
        s.write({stage:{slots:{...changes.stage?.slots,edition:val('')}}})
        break
      }
      case 'run':s.write(startTask((j.epoch??0)+1,s.rev,method(s.live).batch));break
      case 'answer':{
        const req=data.request
        if(!object(req)||req.rootId!=='job')throw Error('invalid_request')
        const out=this.engine.pull('job')
        const real=out.tag==='pending'&&out.requests.find(q=>encode(q)===encode(req))
        if(!real)throw Error('stale_view')
        this.gate.resolveHuman(real,data.answer,'human')
        break
      }
      case 'apply':{
        const tr=new Trace()
        const out=this.engine.pull('job',null,tr)
        if(out.tag!=='ready'||!object(out.value)||out.value.tier!=='proposal')throw Error('not_recommended')
        const p=out.value as unknown as Proposal
        const result=this.gate.promoteProposal({...p,units:{...p.units,job:this.gate.completion('job',j,p,tr)}},{actor:'human'})
        if(result.tag==='conflict')throw Error(result.reason)
        break
      }
      case 'stop':s.write({job:stop});break
      case 'restore':s.write({stage:{slots:{...Object.fromEntries(Object.entries(stageValues).map(([k,v])=>[k,val(v)])),edition:val('')}},job:stop});break
      default:throw Error('invalid_command')
    }
    return this.snapshot(true)
  }
}
