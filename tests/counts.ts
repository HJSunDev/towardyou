import {DatabaseSync} from 'node:sqlite'
export function databaseCounts(path:string):{rev:number}&Record<string,number>{
 const db=new DatabaseSync(path,{readOnly:true})
 try{return {rev:Number(db.prepare("SELECT v FROM meta WHERE k='rev'").get()?.v),
   ...Object.fromEntries(['unit_versions','resolutions','receipts'].map(table=>[table,Number(db.prepare('SELECT count(*) n FROM '+table).get()?.n)]))}}
 finally{db.close()}
}
