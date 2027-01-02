import { parse } from '@babel/parser'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve, relative, dirname } from 'node:path'
import assert from 'node:assert/strict'

const allowed:Record<string,string[]>={kernel:[], 'ops-std':['kernel'], bootstrap:['kernel','ops-std'], 'views-web':['kernel','ops-std']}
const check=(file:string,from:string,spec:string)=>{
  const path=spec.startsWith('.')?relative('.',resolve(dirname(file),spec)).replaceAll('\\','/'):spec.replace('@towardyou/','packages/')
  const target=path.split('/')[1]!
  if(path.startsWith('packages/')){
    assert(target===from||allowed[from]!.includes(target),file+' → '+spec)
    assert(!(path.endsWith('/sqlite.ts')||path.endsWith('/sqlite'))||file.endsWith('kernel/sqlite.ts'),file+' → host storage')
  }else assert(file.endsWith('kernel/sqlite.ts')&&spec==='node:sqlite' ||
    from==='views-web'&&spec.startsWith('three') || from==='kernel'&&spec.startsWith('@noble/hashes/'),file+' → '+spec)
}
for(const dir of ['packages','host','scripts','tests']){
  for(const entry of readdirSync(dir,{recursive:true,encoding:'utf8'})){
    if(!entry.endsWith('.ts')||entry.includes('node_modules'))continue
    const file=dir+'/'+entry.replaceAll('\\','/'), from=file.split('/')[1]!
    const ast=parse(readFileSync(file,'utf8'),{plugins:['typescript'],sourceType:'module',createImportExpressions:true})
    JSON.stringify(ast,(_,node)=>{
      if(node?.type==='TSAnyKeyword')throw Error(file+' explicit any @'+node.loc.start.line)
      if(dir==='packages'&&node){
        if((from==='kernel'&&!file.endsWith('kernel/sqlite.ts')||from==='ops-std'||from==='bootstrap')&&
          node.type==='Identifier'&&['document','window','process','fetch','XMLHttpRequest','localStorage','indexedDB'].includes(node.name))
          throw Error(file+' platform dependency '+node.name)
        if(node.type==='ImportExpression'||node.type==='TSImportType')check(file,from,(node.source??node.argument).value)
        if(node.source?.type==='StringLiteral'&&node.type!=='ImportExpression')check(file,from,node.source.value)
        if(node.type==='CallExpression'&&node.callee.name==='require')throw Error(file+' use static imports')
      }
      return node
    })
  }
}
const kernelLines=readdirSync('packages/kernel').filter(f=>f.endsWith('.ts')).reduce((n,f)=>n+readFileSync('packages/kernel/'+f,'utf8').trimEnd().split('\n').length,0)
assert(kernelLines<800,'kernel LOC budget exceeded')
console.log('Kernel lines:',kernelLines)
console.log('Boundaries and explicit-any check passed')
