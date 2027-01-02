import {lstatSync,mkdirSync,mkdtempSync,realpathSync,rmSync} from 'node:fs'
import {dirname,resolve,join} from 'node:path'

// The only removable path is the directory returned by this particular mkdtemp.
export function workspace(prefix:'cost'|'browser'|'hot'|'recovery'){
  const root=resolve('.cache')
  mkdirSync(root,{recursive:true})
  if(realpathSync(root)!==root)throw Error('unexpected cache location')
  const dir=mkdtempSync(join(root,prefix+'-'))
  const created=lstatSync(dir)
  console.log('Test workspace (retained on failure):',dir)
  return {dir,finish(){
    const entry=lstatSync(dir)
    if(dirname(dir)!==root||realpathSync(dir)!==dir||!entry.isDirectory()||
       entry.dev!==created.dev||entry.ino!==created.ino)throw Error('test workspace changed')
    rmSync(dir,{recursive:true,maxRetries:5,retryDelay:120})
  }}
}
