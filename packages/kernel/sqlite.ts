import {DatabaseSync} from 'node:sqlite'
import type {Unit,SlotPtr,ReceiptRow,ResolutionRow} from './types.ts'
import {encode,hash,merge,validate,type Entry,type Changes,type Proposal,type Writer} from './values.ts'
type Data={data:string|null}
const parse=(r:Data|undefined):Unit|undefined=>r?.data?JSON.parse(r.data):undefined
export class SQLite implements Writer{
  db:DatabaseSync
  rev=0
  live=new Map<string,Unit>()
  roots=new Set<string>()
  constructor(file=':memory:'){
    this.db=new DatabaseSync(file)
    if(this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get()&&
      this.db.prepare("SELECT v FROM meta WHERE k='format'").get()?.v!==1){this.db.close();throw Error('unknown_format')}
    this.db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2000;
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v INTEGER);
      CREATE TABLE IF NOT EXISTS unit_versions(id TEXT,rev INTEGER,data TEXT,PRIMARY KEY(id,rev));
      CREATE TABLE IF NOT EXISTS blobs(hash TEXT PRIMARY KEY,mime TEXT,bytes BLOB);
      CREATE TABLE IF NOT EXISTS resolutions(call_key TEXT PRIMARY KEY,actor TEXT,outcome TEXT,rev INTEGER);
      CREATE TABLE IF NOT EXISTS receipts(intent_key TEXT,state TEXT,detail TEXT,rev INTEGER,PRIMARY KEY(intent_key,rev));
      INSERT OR IGNORE INTO meta VALUES ('rev',0),('format',1);`)
    if(this.db.prepare("SELECT v FROM meta WHERE k='format'").get()?.v!==1)throw Error('unknown_format')
    this.rev=Number(this.db.prepare("SELECT v FROM meta WHERE k='rev'").get()?.v)
    for(const r of this.db.prepare('SELECT data,max(rev) FROM unit_versions GROUP BY id').all()){
      const u=parse(r as Data)
      if(u)this.set(u.id,u)
    }
    for(const r of this.db.prepare("SELECT intent_key,max(rev) FROM receipts GROUP BY intent_key HAVING state='in_flight'").all())
      this.write({},{intentKey:String(r.intent_key),state:'unknown',detail:'interrupted_in_flight',rev:this.rev+1})
  }
  set(id:string,u?:Unit){
    u?this.live.set(id,u):this.live.delete(id)
    u?.root?.active?this.roots.add(id):this.roots.delete(id)
  }
  read(id:string,at:number){
    return at===this.rev?this.live.get(id):parse(this.db.prepare('SELECT data FROM unit_versions WHERE id=? AND rev<=? ORDER BY rev DESC LIMIT 1').get(id,at) as Data|undefined)
  }
  resolution(k:string,at?:number):ResolutionRow|undefined{
    const r=this.db.prepare('SELECT * FROM resolutions WHERE call_key=? AND rev<=?').get(k,at??this.rev)
    if(r)return {actor:r.actor as ResolutionRow['actor'],callKey:String(r.call_key),rev:Number(r.rev),outcome:JSON.parse(String(r.outcome))}
  }
  receipt(k:string,at?:number):ReceiptRow|undefined{
    const r=this.db.prepare('SELECT * FROM receipts WHERE intent_key=? AND rev<=? ORDER BY rev DESC LIMIT 1').get(k,at??this.rev)
    if(r)return {intentKey:String(r.intent_key),state:r.state as ReceiptRow['state'],detail:String(r.detail),rev:Number(r.rev)}
  }
  blob(bytes:Uint8Array,mime:string){
    const h=hash(bytes)
    this.db.prepare('INSERT OR IGNORE INTO blobs VALUES(?,?,?)').run(h,mime,bytes)
    return {$blob:h,mime,bytes:bytes.byteLength}
  }
  write(units:Changes,row?:Entry){
    validate({tier:'scratch',id:'commit',units},this.rev)
    const rev=this.rev+1, pending=new Map<string,Unit|undefined>()
    this.db.exec('BEGIN IMMEDIATE')
    try{
      if(!this.db.prepare("UPDATE meta SET v=? WHERE k='rev' AND v=?").run(rev,this.rev).changes)throw Error('stale_writer')
      const insert=this.db.prepare('INSERT INTO unit_versions VALUES(?,?,?)')
      for(const [id,p] of Object.entries(units)){
        if(!this.live.has(id)&&this.db.prepare('SELECT 1 FROM unit_versions WHERE id=?').get(id))throw Error('reused_id')
        const u=merge(id,this.live.get(id),p),data=u?encode(u):null
        insert.run(id,rev,data)
        pending.set(id,parse({data}))
      }
      if(row&&'callKey' in row)this.db.prepare('INSERT INTO resolutions VALUES(?,?,?,?)').run(row.callKey,row.actor,encode(row.outcome),rev)
      else if(row)this.db.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(row.intentKey,row.state,row.detail,rev)
      this.db.exec('COMMIT')
    }catch(e){this.db.exec('ROLLBACK');throw e}
    this.rev=rev
    for(const [id,u] of pending)this.set(id,u)
    return rev
  }
  changed(p:Proposal,reads:SlotPtr[]){
    const slots=new Map<string,Set<string>>()
    for(const [id,patch] of Object.entries(p.units))slots.set(id,new Set(Object.keys(patch?.slots??{})))
    for(const r of [...reads,...p.readSet??[]]){
      if(!slots.has(r.$ref))slots.set(r.$ref,new Set())
      slots.get(r.$ref)!.add(r.slot)
    }
    for(const [id,names] of slots){
      const fields=(u?:Unit)=>u?[u.parentId,u.contract,u.root,p.units[id]===null?u.slots:[...names].map(k=>u.slots[k])]:null
      const base=fields(this.read(id,p.baseRev))
      for(const row of this.db.prepare('SELECT data FROM unit_versions WHERE id=? AND rev>? ORDER BY rev').all(id,p.baseRev))
        if(encode(base)!==encode(fields(parse(row as Data))))return {id,slots:[...names],base,changed:fields(parse(row as Data)),head:fields(this.live.get(id)),proposed:p.units[id]}
    }
  }
  close(){this.db.close()}
}
